import prisma, { getShard } from "@codity/db";
import { Job, JobStatus } from "@codity/db";
import { calculateBackoffDelay } from "@codity/shared";
import { RetryStrategy } from "@prisma/client";
import { logger } from "./logger.js";
import { publishJobEvent } from "./events.js";
import { generateFailureSummary } from "./ai.js";

type JobHandler = (job: Job) => Promise<Record<string, unknown>>;

const handlers = new Map<string, JobHandler>();

export function registerJobHandler(name: string, handler: JobHandler) {
  handlers.set(name, handler);
}

/**
 * Executes a job. The handler is looked up by queue name.
 * Falls back to a default handler if none registered.
 */
export async function executeJob(job: Job): Promise<void> {
  const shard = getShard(job.queueId);
  const startTime = Date.now();
  const execution = await shard.jobExecution.create({
    data: {
      jobId: job.id,
      workerId: job.claimedBy!,
      attempt: job.attempt + 1,
      status: "running",
    },
  });

  const updatedToRunning = await shard.job.update({
    where: { id: job.id },
    data: { status: "RUNNING", startedAt: new Date() },
  });
  publishJobEvent("JOB_UPDATED", updatedToRunning);

  try {
    const handler = handlers.get(job.queueName);
    const result = handler
      ? await handler(job)
      : await defaultHandler(job);

    const durationMs = Date.now() - startTime;

    const [updatedToCompleted] = await shard.$transaction([
      shard.job.update({
        where: { id: job.id },
        data: {
          status: "COMPLETED",
          completedAt: new Date(),
        },
      }),
      shard.jobExecution.update({
        where: { id: execution.id },
        data: {
          status: "completed",
          completedAt: new Date(),
          durationMs,
          result: result as any,
        },
      }),
      shard.jobLog.create({
        data: {
          jobId: job.id,
          level: "info",
          message: `Job completed in ${durationMs}ms`,
          metadata: { attempt: job.attempt + 1, durationMs } as any,
        },
      }),
    ]);

    logger.info({ jobId: job.id, durationMs }, "Job completed");

    // Resolve downstream dependencies
    await resolveDependencies(shard, job.id);
  } catch (err) {
    const durationMs = Date.now() - startTime;
    const errorMessage = err instanceof Error ? err.message : String(err);
    const errorStack = err instanceof Error ? err.stack : undefined;

    await handleJobFailure(job, execution.id, errorMessage, errorStack, durationMs);
  }
}

async function handleJobFailure(
  job: Job,
  executionId: string,
  errorMessage: string,
  errorStack: string | undefined,
  durationMs: number
) {
  const shard = getShard(job.queueId);
  const maxRetries = job.maxRetries ?? 3;
  const newAttempt = job.attempt + 1;

  // Log the failure
  await shard.jobLog.create({
    data: {
      jobId: job.id,
      level: "error",
      message: errorMessage,
      metadata: { attempt: newAttempt, stack: errorStack },
    },
  });

  // Update execution record
  await shard.jobExecution.update({
    where: { id: executionId },
    data: {
      status: "failed",
      completedAt: new Date(),
      durationMs,
      error: { message: errorMessage, stack: errorStack },
    },
  });

  if (newAttempt >= maxRetries) {
    // Move to dead letter queue
    const [updatedToDlq] = await shard.$transaction([
      shard.job.update({
        where: { id: job.id },
        data: {
          status: "DEAD_LETTER",
          lastError: errorMessage,
          completedAt: new Date(),
        },
      }),
      shard.deadLetterQueueEntry.create({
        data: {
          jobId: job.id,
          queueId: job.queueId,
          projectId: job.projectId,
          payload: job.payload as any,
          metadata: job.metadata as any,
          lastError: errorMessage,
          attempts: newAttempt,
        },
      }),
      shard.retryHistory.create({
        data: {
          jobId: job.id,
          attempt: newAttempt,
          error: { message: errorMessage },
          backoffDelayMs: 0,
          reason: "Max retries exceeded — moved to DLQ",
        },
      }),
    ]);

    publishJobEvent("JOB_UPDATED", updatedToDlq);
    logger.warn({ jobId: job.id, attempts: newAttempt }, "Job moved to DLQ");

    // Asynchronously generate AI summary (fire and forget)
    generateFailureSummary(job.id, job.queueId, errorMessage, errorStack).catch((err) => {
      logger.error({ err, jobId: job.id }, "Failed to initiate AI summary generation");
    });
  } else {
    // Retry with backoff
    const queue = await prisma.queue.findUnique({ where: { id: job.queueId } });
    const strategy = (queue?.retryStrategy as any) || RetryStrategy.EXPONENTIAL_BACKOFF;
    const baseDelay = queue?.retryBaseDelayMs || 1000;
    const maxDelay = queue?.retryMaxDelayMs || 60000;

    const backoffMs = calculateBackoffDelay({
      strategy,
      attempt: newAttempt,
      baseDelayMs: baseDelay,
      maxDelayMs: maxDelay,
    });

    const scheduledAt = new Date(Date.now() + backoffMs);

    const [updatedToQueued] = await shard.$transaction([
      shard.job.update({
        where: { id: job.id },
        data: {
          status: "QUEUED",
          attempt: newAttempt,
          lastError: errorMessage,
          claimedBy: null,
          claimedAt: null,
          startedAt: null,
          scheduledAt,
        },
      }),
      shard.retryHistory.create({
        data: {
          jobId: job.id,
          attempt: newAttempt,
          error: { message: errorMessage },
          backoffDelayMs: backoffMs,
          reason: `Retry ${newAttempt}/${maxRetries}`,
        },
      }),
    ]);

    publishJobEvent("JOB_UPDATED", updatedToQueued);

    logger.info(
      { jobId: job.id, attempt: newAttempt, backoffMs, scheduledAt },
      "Job scheduled for retry"
    );
  }
}

async function defaultHandler(job: Job): Promise<Record<string, unknown>> {
  logger.warn({ jobId: job.id, queueName: job.queueName }, "No handler registered for queue");
  return { processed: true, handler: "default" };
}

async function resolveDependencies(shard: any, completedJobId: string) {
  try {
    const dependentLinks = await shard.jobDependency.findMany({
      where: { dependencyId: completedJobId },
      select: { dependentId: true },
    });

    if (dependentLinks.length === 0) return;

    const dependentIds = dependentLinks.map((l: { dependentId: string }) => l.dependentId);

    for (const depId of dependentIds) {
      const job = await shard.job.findUnique({
        where: { id: depId },
        include: { dependencies: { include: { dependency: { select: { status: true } } } } },
      });

      if (!job || job.status !== "BLOCKED") continue;

      const allCompleted = job.dependencies.every(
        (d: { dependency: { status: string } }) => d.dependency.status === "COMPLETED"
      );

      if (allCompleted) {
        let nextStatus: string = "QUEUED";
        if (job.scheduledAt && job.scheduledAt.getTime() > Date.now()) {
          nextStatus = "SCHEDULED";
        }

        const updated = await shard.job.update({
          where: { id: job.id },
          data: { status: nextStatus },
        });

        publishJobEvent("JOB_UPDATED", updated);
        logger.info({ jobId: job.id, nextStatus }, "Job dependencies resolved, unblocked");
      }
    }
  } catch (err) {
    logger.error({ completedJobId, err }, "Failed to resolve job dependencies");
  }
}
