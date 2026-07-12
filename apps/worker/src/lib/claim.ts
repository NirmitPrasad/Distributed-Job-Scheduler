import { Prisma } from "@prisma/client";
import { shards } from "@codity/db";
import { logger } from "./logger.js";
import { publishJobEvent } from "./events.js";

/**
 * Atomically claims the next available job for a worker using
 * SELECT ... FOR UPDATE SKIP LOCKED.
 *
 * This is the core correctness guarantee: multiple workers polling
 * simultaneously will never claim the same job, because SKIP LOCKED
 * causes each row to be claimed by exactly one transaction.
 *
 * Returns null if no jobs are available.
 */
export async function claimJob(workerId: string, activeJobsPerQueue: Map<string, number> = new Map()) {
  for (const shard of shards) {
    try {
      const result = await shard.$transaction(async (tx) => {
        // 1. Fetch queues to determine which are at their local concurrency limit
        const queues = await tx.queue.findMany({ select: { id: true, concurrencyLimit: true } });
        const excludeQueueIds = queues
          .filter((q) => (activeJobsPerQueue.get(q.id) || 0) >= q.concurrencyLimit)
          .map((q) => q.id);

        const excludeCondition = excludeQueueIds.length > 0 
          ? Prisma.sql`AND q.id NOT IN (${Prisma.join(excludeQueueIds)})`
          : Prisma.empty;

        // Find the next claimable job
        const job = await tx.$queryRaw<
          Array<{ id: string }>
        >`
          SELECT j.id
          FROM jobs j
          JOIN queues q ON q.id = j.queue_id
          WHERE j.status IN ('QUEUED', 'SCHEDULED')
            AND (j.scheduled_at IS NULL OR j.scheduled_at <= NOW())
            AND q.is_paused = false
            ${excludeCondition}
            AND q.concurrency_limit > (
              SELECT COUNT(*) FROM jobs j2
              WHERE j2.queue_id = j.queue_id
                AND j2.status IN ('CLAIMED', 'RUNNING')
            )
          ORDER BY j.priority DESC, j.created_at ASC
          LIMIT 1
          FOR UPDATE OF j SKIP LOCKED
        `;

        if (!job || job.length === 0) {
          return null;
        }

        const jobId = job[0].id;

        // Mark as claimed
        await tx.job.update({
          where: { id: jobId },
          data: {
            status: "CLAIMED",
            claimedBy: workerId,
            claimedAt: new Date(),
          },
        });

        // Fetch full job data
        return tx.job.findUnique({ where: { id: jobId } });
      });

      if (result) {
        logger.info({ jobId: result.id, workerId, queueName: result.queueName }, "Job claimed from shard");
        publishJobEvent("JOB_UPDATED", result);
        return result;
      }
    } catch (err) {
      logger.error({ err, workerId }, "Error claiming job from shard");
    }
  }

  return null;
}
