import { Router, Request, Response, NextFunction } from "express";
import { v4 as uuidv4 } from "uuid";
import prisma, { getShard, shards, isShardingEnabled } from "@codity/db";
import {
  CreateJobSchema,
  CreateBatchSchema,
  JobFilterSchema,
  RetryJobSchema,
  JobStatus,
  JobType,
} from "@codity/shared";
import { validate, createAppError } from "../lib/errors.js";
import { authenticate, verifyJobAccess, verifyQueueAccess, getUserProjectIds } from "../lib/auth.js";
import { strictLimiter } from "../middleware/rateLimiter.js";
import { broadcast } from "../lib/websocket.js";
import { Prisma } from "@prisma/client";

const router = Router();

router.use(authenticate);

// ── Trigger a test job (quick one-click) ───────────────────────────
router.post("/trigger", strictLimiter, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { queueId, dependencyId } = req.body;
    if (!queueId) {
      throw createAppError(400, "VALIDATION_ERROR", "queueId is required");
    }
    await verifyQueueAccess(req, queueId);

    const queue = await prisma.queue.findUnique({ where: { id: queueId } });
    if (!queue) {
      throw createAppError(404, "QUEUE_NOT_FOUND", "Queue not found");
    }

    let computedStatus = JobStatus.QUEUED;
    
    if (dependencyId) {
      const parentJob = await getShard(queueId).job.findUnique({
        where: { id: dependencyId },
        select: { id: true, status: true },
      });
      if (!parentJob) {
        throw createAppError(404, "NOT_FOUND", "Dependency job not found");
      }
      if (parentJob.status !== JobStatus.COMPLETED) {
        computedStatus = JobStatus.BLOCKED;
      }
    }

    const job = await getShard(queueId).job.create({
      data: {
        queueId,
        queueName: queue.name,
        projectId: queue.projectId,
        type: JobType.IMMEDIATE,
        status: computedStatus,
        priority: 0,
        payload: { triggeredBy: req.userId, triggeredAt: new Date().toISOString(), test: true },
        maxRetries: queue.maxRetries,
        dependencies: dependencyId ? {
          create: [{ dependencyId }]
        } : undefined,
      },
    });

    await getShard(queueId).$executeRaw`SELECT pg_notify('new_job', ${queueId})`;

    broadcast({ type: "JOB_CREATED", data: job });

    res.status(201).json(job);
  } catch (err) {
    next(err);
  }
});

// ── Create job ──────────────────────────────────────────────────
router.post("/", strictLimiter, validate(CreateJobSchema), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { queueId, type, payload, metadata, priority, scheduledAt, cronExpression, idempotencyKey, maxRetries, delaySeconds, dependencies } = req.body;

    // Idempotency: check existing key
    if (idempotencyKey) {
      const existing = await prisma.job.findUnique({ where: { idempotencyKey } });
      if (existing) {
        res.status(200).json(existing);
        return;
      }
    }

    const queue = await prisma.queue.findUnique({ where: { id: queueId } });
    if (!queue) {
      throw createAppError(404, "QUEUE_NOT_FOUND", "Queue not found");
    }
    await verifyQueueAccess(req, queueId);

    let computedStatus: JobStatus = JobStatus.QUEUED;
    let computedScheduledAt: Date | null = null;
    let computedNextRunAt: Date | null = null;

    if (type === JobType.DELAYED && delaySeconds) {
      computedScheduledAt = new Date(Date.now() + delaySeconds * 1000);
      computedStatus = JobStatus.SCHEDULED;
    } else if (type === JobType.SCHEDULED && scheduledAt) {
      computedScheduledAt = new Date(scheduledAt);
      computedStatus = JobStatus.SCHEDULED;
    } else if (type === JobType.RECURRING && cronExpression) {
      computedNextRunAt = new Date(); // simplified; real cron parsing in worker
      computedStatus = JobStatus.SCHEDULED;
    }

    if (dependencies && dependencies.length > 0) {
      const parentJobs = await getShard(queueId).job.findMany({
        where: { id: { in: dependencies } },
        select: { id: true, status: true },
      });
      if (parentJobs.length !== dependencies.length) {
        throw createAppError(400, "VALIDATION_ERROR", "One or more dependency jobs not found");
      }
      if (parentJobs.some((j: { status: string }) => j.status !== JobStatus.COMPLETED)) {
        computedStatus = JobStatus.BLOCKED;
      }
    }

    const job = await getShard(queueId).job.create({
      data: {
        queueId,
        queueName: queue.name,
        projectId: queue.projectId,
        type: type || JobType.IMMEDIATE,
        status: computedStatus,
        priority: priority ?? 0,
        payload: payload ?? undefined,
        metadata: metadata ?? undefined,
        idempotencyKey: idempotencyKey ?? undefined,
        scheduledAt: computedScheduledAt,
        cronExpression: cronExpression ?? undefined,
        nextRunAt: computedNextRunAt,
        maxRetries: maxRetries ?? queue.maxRetries,
        dependencies: dependencies && dependencies.length > 0 ? {
          create: dependencies.map((depId: string) => ({ dependencyId: depId }))
        } : undefined,
      },
    });

    await getShard(queueId).$executeRaw`SELECT pg_notify('new_job', ${queueId})`;

    broadcast({ type: "JOB_CREATED", data: job });

    res.status(201).json(job);
  } catch (err) {
    next(err);
  }
});

// ── Create batch ────────────────────────────────────────────────
router.post("/batch", strictLimiter, validate(CreateBatchSchema), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { queueId, jobs } = req.body;
    const batchId = uuidv4();

    const queue = await prisma.queue.findUnique({ where: { id: queueId } });
    if (!queue) {
      throw createAppError(404, "QUEUE_NOT_FOUND", "Queue not found");
    }
    await verifyQueueAccess(req, queueId);

    const shard = getShard(queueId);
    const created = await shard.$transaction(
      jobs.map((job: { payload?: Record<string, unknown>; metadata?: Record<string, unknown>; priority?: number }, index: number) =>
        shard.job.create({
          data: {
            queueId,
            queueName: queue.name,
            projectId: queue.projectId,
            type: JobType.BATCH,
            status: JobStatus.QUEUED,
            priority: job.priority ?? 0,
            payload: job.payload ? (job.payload as Prisma.InputJsonValue) : undefined,
            metadata: job.metadata ? (job.metadata as Prisma.InputJsonValue) : undefined,
            batchId,
            batchIndex: index,
          },
        })
      )
    );

    await getShard(queueId).$executeRaw`SELECT pg_notify('new_job', ${queueId})`;

    created.forEach((job: any) => broadcast({ type: "JOB_CREATED", data: job }));

    res.status(201).json({ batchId, jobs: created });
  } catch (err) {
    next(err);
  }
});

// ── List jobs (cursor-based) ───────────────────────────────────
router.get("/", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const parsed = JobFilterSchema.safeParse(req.query);
    if (!parsed.success) {
      throw createAppError(400, "VALIDATION_ERROR", "Invalid query parameters", parsed.error.errors);
    }

    const { queueId, projectId, status, type, from, to, cursor, limit } = parsed.data;

    const where: Record<string, unknown> = {};

    if (queueId) where.queueId = queueId;
    if (status) where.status = status;
    if (type) where.type = type;

    if (req.userRole !== "ADMIN") {
      const userProjectIds = await getUserProjectIds(req.userId!);
      if (projectId && !userProjectIds.includes(projectId)) {
        throw createAppError(403, "FORBIDDEN", "You do not have access to this project");
      }
      where.projectId = projectId || { in: userProjectIds };
    } else if (projectId) {
      where.projectId = projectId;
    }

    if (from || to) {
      where.createdAt = {
        ...(from && { gte: new Date(from) }),
        ...(to && { lte: new Date(to) }),
      };
    }

    if (cursor) {
      where.createdAt = { ...(where.createdAt as object), lt: await getCursorDate(cursor) };
    }

    const shard = getShard(queueId);
    const jobs = await shard.job.findMany({
      where,
      orderBy: [{ priority: "desc" }, { createdAt: "desc" }],
      take: limit + 1,
      include: {
        queue: { select: { id: true, name: true } },
      },
    });

    const hasMore = jobs.length > limit;
    const data = hasMore ? jobs.slice(0, limit) : jobs;
    const nextCursor = hasMore ? data[data.length - 1]?.id ?? null : null;

    res.json({ data, nextCursor, hasMore });
  } catch (err) {
    next(err);
  }
});

// ── Get job detail ──────────────────────────────────────────────
router.get("/:id", async (req: Request, res: Response, next: NextFunction) => {
  try {
    await verifyJobAccess(req, req.params.id as string);

    const job = await prisma.job.findUnique({
      where: { id: req.params.id as string },
      include: {
        queue: { select: { id: true, name: true } },
        executions: { orderBy: { startedAt: "desc" } },
        retryHistories: { orderBy: { retriedAt: "desc" } },
        logs: { orderBy: { timestamp: "desc" }, take: 100 },
      },
    });

    if (!job) {
      throw createAppError(404, "NOT_FOUND", "Job not found");
    }

    res.json(job);
  } catch (err) {
    next(err);
  }
});

// ── Cancel a job ────────────────────────────────────────────────
router.post("/:id/cancel", async (req: Request, res: Response, next: NextFunction) => {
  try {
    await verifyJobAccess(req, req.params.id as string);

    const job = await prisma.job.findUnique({ where: { id: req.params.id as string } });
    if (!job) {
      throw createAppError(404, "NOT_FOUND", "Job not found");
    }

    if (!["QUEUED", "SCHEDULED"].includes(job.status)) {
      throw createAppError(409, "INVALID_STATUS", "Can only cancel queued or scheduled jobs");
    }

    const updated = await prisma.job.update({
      where: { id: req.params.id as string },
      data: { status: JobStatus.FAILED, lastError: "Cancelled by user", completedAt: new Date() },
    });

    broadcast({ type: "JOB_UPDATED", data: updated });

    res.json(updated);
  } catch (err) {
    next(err);
  }
});

// ── Retry from DLQ ─────────────────────────────────────────────
router.post("/retry", validate(RetryJobSchema), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { jobId } = req.body;
    
    await verifyJobAccess(req, jobId as string);

    let dlqEntry = null;
    let targetShard = null;
    const shardsToQuery = isShardingEnabled() ? shards : [shards[0]];

    for (const s of shardsToQuery) {
      dlqEntry = await s.deadLetterQueueEntry.findUnique({ where: { jobId } });
      if (dlqEntry) {
        targetShard = s;
        break;
      }
    }

    if (!dlqEntry || !targetShard) {
      throw createAppError(404, "NOT_FOUND", "Job not found in dead letter queue");
    }

    const job = await targetShard.job.findUnique({ where: { id: jobId } });
    if (!job) {
      throw createAppError(404, "NOT_FOUND", "Original job not found");
    }

    await targetShard.$transaction([
      targetShard.job.update({
        where: { id: jobId },
        data: {
          status: JobStatus.QUEUED,
          attempt: 0,
          lastError: null,
          claimedBy: null,
          claimedAt: null,
          startedAt: null,
          completedAt: null,
        },
      }),
      targetShard.deadLetterQueueEntry.update({
        where: { jobId },
        data: { isRetried: true, retriedAt: new Date() },
      }),
    ]);

    const updatedJob = await targetShard.job.findUnique({ where: { id: jobId } });
    if (updatedJob) {
      broadcast({ type: "JOB_UPDATED", data: updatedJob });
    }

    res.json({ message: "Job requeued from DLQ" });
  } catch (err) {
    next(err);
  }
});

// ── Get DLQ entries ────────────────────────────────────────────

// ── Retry a failed job directly ────────────────────────────────────
router.post("/:id/retry", async (req: Request, res: Response, next: NextFunction) => {
  try {
    await verifyJobAccess(req, req.params.id as string);

    // we must get queueId to use the correct shard
    // Since we only have the Job ID, we must find it across all shards, or just rely on a unified view if possible
    // Wait, since we are only querying one ID, we'll try to find it in the shards.
    let job = null;
    let targetShard = null;
    const shardsToQuery = isShardingEnabled() ? shards : [shards[0]];

    for (const s of shardsToQuery) {
      job = await s.job.findUnique({ where: { id: req.params.id as string } });
      if (job) {
        targetShard = s;
        break;
      }
    }

    if (!job || !targetShard) {
      throw createAppError(404, "NOT_FOUND", "Job not found");
    }
    if (!["FAILED", "DEAD_LETTER"].includes(job.status)) {
      throw createAppError(409, "INVALID_STATUS", "Can only retry failed or dead-letter jobs");
    }

    const updated = await targetShard.job.update({
      where: { id: req.params.id as string },
      data: {
        status: JobStatus.QUEUED,
        attempt: 0,
        lastError: null,
        claimedBy: null,
        claimedAt: null,
        startedAt: null,
        completedAt: null,
      },
    });

    broadcast({ type: "JOB_UPDATED", data: updated });

    res.json(updated);
  } catch (err) {
    next(err);
  }
});

// ── Bulk Retry from DLQ ─────────────────────────────────────────
router.post("/dlq/bulk-retry", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const queueId = req.body.queueId as string | undefined;
    const projectId = req.body.projectId as string | undefined;

    let userProjectIds: string[] = [];
    if (req.userRole !== "ADMIN") {
      userProjectIds = await getUserProjectIds(req.userId!);
      if (projectId && !userProjectIds.includes(projectId)) {
        throw createAppError(403, "FORBIDDEN", "You do not have access to this project");
      }
    }

    let totalRetried = 0;
    const shardsToQuery = isShardingEnabled() ? shards : [shards[0]];

    for (const shard of shardsToQuery) {
      const where: any = { isRetried: false };
      if (queueId) where.queueId = queueId;
      if (projectId) {
        where.projectId = projectId;
      } else if (req.userRole !== "ADMIN") {
        where.projectId = { in: userProjectIds };
      }

      const entries = await shard.deadLetterQueueEntry.findMany({ where, select: { jobId: true } });
      if (entries.length === 0) continue;

      const jobIds = entries.map(e => e.jobId);

      await shard.$transaction([
        shard.job.updateMany({
          where: { id: { in: jobIds } },
          data: {
            status: JobStatus.QUEUED,
            attempt: 0,
            lastError: null,
            claimedBy: null,
            claimedAt: null,
            startedAt: null,
            completedAt: null,
          },
        }),
        shard.deadLetterQueueEntry.updateMany({
          where: { jobId: { in: jobIds } },
          data: { isRetried: true, retriedAt: new Date() },
        }),
      ]);

      totalRetried += jobIds.length;
    }

    res.json({ message: "Bulk retry completed", retriedCount: totalRetried });
  } catch (err) {
    next(err);
  }
});

// ── Get DLQ entries ────────────────────────────────────────────
router.get("/dlq/list", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const queueId = req.query.queueId as string | undefined;
    const limit = Math.min(parseInt((req.query.limit as string) || "20", 10), 100);

    const where: any = {
      ...(queueId && { queueId }),
      isRetried: false,
    };

    if (req.userRole !== "ADMIN") {
      const userProjectIds = await getUserProjectIds(req.userId!);
      where.projectId = { in: userProjectIds };
    }

    const entries = await prisma.deadLetterQueueEntry.findMany({
      where,
      orderBy: { deadAt: "desc" },
      take: limit,
    });

    res.json(entries);
  } catch (err) {
    next(err);
  }
});

// ── Get job logs ───────────────────────────────────────────────
router.get("/:id/logs", async (req: Request, res: Response, next: NextFunction) => {
  try {
    await verifyJobAccess(req, req.params.id as string);

    const logs = await prisma.jobLog.findMany({
      where: { jobId: req.params.id as string },
      orderBy: { timestamp: "asc" },
    });
    res.json(logs);
  } catch (err) {
    next(err);
  }
});

// ── Get job timeline ──────────────────────────────────────────
router.get("/:id/timeline", async (req: Request, res: Response, next: NextFunction) => {
  try {
    await verifyJobAccess(req, req.params.id as string);

    const job = await prisma.job.findUnique({
      where: { id: req.params.id as string },
      include: {
        executions: { orderBy: { startedAt: "asc" } },
        retryHistories: { orderBy: { retriedAt: "asc" } },
      },
    });

    if (!job) {
      throw createAppError(404, "NOT_FOUND", "Job not found");
    }

    const timeline: Array<{
      status: string;
      timestamp: string;
      workerId?: string;
      reason?: string;
      durationMs?: number;
    }> = [];

    timeline.push({ status: "QUEUED", timestamp: job.createdAt.toISOString() });

    if (job.scheduledAt) {
      timeline.push({ status: "SCHEDULED", timestamp: job.scheduledAt.toISOString() });
    }

    for (const exec of job.executions) {
      timeline.push({
        status: "CLAIMED",
        timestamp: exec.startedAt.toISOString(),
        workerId: exec.workerId,
      });
      timeline.push({
        status: exec.status === "completed" ? "COMPLETED" : "FAILED",
        timestamp: (exec.completedAt || exec.startedAt).toISOString(),
        durationMs: exec.durationMs ?? undefined,
      });
    }

    if (job.status === "DEAD_LETTER") {
      timeline.push({
        status: "DEAD_LETTER",
        timestamp: job.completedAt?.toISOString() || new Date().toISOString(),
        reason: "Max retries exceeded",
      });
    }

    res.json(timeline);
  } catch (err) {
    next(err);
  }
});

async function getCursorDate(jobId: string): Promise<Date> {
  const job = await prisma.job.findUnique({ where: { id: jobId }, select: { createdAt: true } });
  return job?.createdAt ?? new Date();
}

export default router;
