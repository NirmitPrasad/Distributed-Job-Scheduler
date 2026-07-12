import prisma, { shards, isShardingEnabled } from "@codity/db";
import { logger } from "./logger.js";

export class WorkerHeartbeat {
  private interval: ReturnType<typeof setInterval> | null = null;
  private workerId: string;
  private getActiveJobs: () => number = () => 0;

  constructor(workerId: string) {
    this.workerId = workerId;
  }

  async start(hostname: string, pid: number, getActiveJobs: () => number) {
    this.getActiveJobs = getActiveJobs;

    // Register worker
    await prisma.worker.upsert({
      where: { id: this.workerId },
      create: {
        id: this.workerId,
        hostname,
        pid,
        startedAt: new Date(),
        lastHeartbeat: new Date(),
        isAlive: true,
      },
      update: {
        hostname,
        pid,
        lastHeartbeat: new Date(),
        isAlive: true,
      },
    });

    logger.info({ workerId: this.workerId, hostname, pid }, "Worker registered");

    this.interval = setInterval(async () => {
      try {
        await prisma.worker.update({
          where: { id: this.workerId },
          data: { lastHeartbeat: new Date(), isAlive: true },
        });

        await prisma.workerHeartbeat.create({
          data: {
            workerId: this.workerId,
            activeJobs: this.getActiveJobs(),
          },
        });
      } catch (err) {
        logger.error({ err, workerId: this.workerId }, "Failed to send heartbeat");
      }
    }, parseInt(process.env.WORKER_HEARTBEAT_INTERVAL_MS || "15000", 10));

    logger.info({ workerId: this.workerId }, "Heartbeat started");
  }

  async stop() {
    if (this.interval) {
      clearInterval(this.interval);
      this.interval = null;
    }

    try {
      await prisma.worker.update({
        where: { id: this.workerId },
        data: { isAlive: false },
      });
      logger.info({ workerId: this.workerId }, "Worker marked as dead");
    } catch (err) {
      logger.error({ err, workerId: this.workerId }, "Failed to stop heartbeat");
    }
  }
}

/**
 * Detects and marks dead workers (missed heartbeats for > 2x interval).
 */
export async function detectDeadWorkers() {
  const threshold = new Date(Date.now() - 60000); // 1 minute threshold

  const deadWorkers = await prisma.worker.findMany({
    where: {
      isAlive: true,
      lastHeartbeat: { lt: threshold },
    },
    select: { id: true },
  });

  if (deadWorkers.length === 0) return;

  const deadWorkerIds = deadWorkers.map((w) => w.id);

  // Mark workers as dead
  await prisma.worker.updateMany({
    where: { id: { in: deadWorkerIds } },
    data: { isAlive: false },
  });

  // Return their jobs back to QUEUED across all shards
  let totalRequeued = 0;
  const shardsToReset = isShardingEnabled() ? shards : [shards[0]];

  for (const shard of shardsToReset) {
    const resetJobs = await shard.job.updateMany({
      where: {
        claimedBy: { in: deadWorkerIds },
        status: { in: ["CLAIMED", "RUNNING"] },
      },
      data: {
        status: "QUEUED",
        claimedBy: null,
        claimedAt: null,
        startedAt: null,
      },
    });
    totalRequeued += resetJobs.count;
  }

  logger.warn(
    { deadWorkersCount: deadWorkers.length, jobsRequeued: totalRequeued },
    "Detected dead workers and requeued their jobs"
  );
}
