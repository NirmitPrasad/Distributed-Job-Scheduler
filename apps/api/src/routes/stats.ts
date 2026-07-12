import { Router, Request, Response, NextFunction } from "express";
import prisma, { setShardingEnabled, isShardingEnabled } from "@codity/db";
import { authenticate, getUserProjectIds } from "../lib/auth.js";
import { createAppError } from "../lib/errors.js";

const router = Router();

router.use(authenticate);

// ── Global stats (admin sees all; user sees only their org's projects) ──
router.get("/", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const isAdmin = req.userRole === "ADMIN";

    const userProjectIds = isAdmin ? [] : await getUserProjectIds(req.userId!);
    const jobWhere = isAdmin
      ? {}
      : { projectId: { in: userProjectIds } };
    const dlqWhere = isAdmin
      ? { isRetried: false as const }
      : { isRetried: false as const, projectId: { in: userProjectIds } };

    const [queued, running, completed, failed, deadLetter, workers] = await Promise.all([
      prisma.job.count({ where: { ...jobWhere, status: "QUEUED" } }),
      prisma.job.count({ where: { ...jobWhere, status: { in: ["RUNNING", "CLAIMED"] } } }),
      prisma.job.count({ where: { ...jobWhere, status: "COMPLETED" } }),
      prisma.job.count({ where: { ...jobWhere, status: "FAILED" } }),
      prisma.deadLetterQueueEntry.count({ where: dlqWhere }),
      prisma.worker.count({ where: { isAlive: true } }),
    ]);

    res.json({ queued, running, completed, failed, deadLetter, workers });
  } catch (err) {
    next(err);
  }
});

// ── Throughput time-series (last 24h, bucketed by hour) ────────────
router.get("/throughput", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const isAdmin = req.userRole === "ADMIN";
    const twentyFourHoursAgo = new Date(Date.now() - 24 * 3600_000);

    let throughput: Array<{ hour: string; completed: number; failed: number }>;

    if (isAdmin) {
      const rows = await prisma.$queryRaw<
        Array<{ hour: Date; completed: bigint; failed: bigint }>
      >`
        SELECT
          date_trunc('hour', completed_at) AS hour,
          COUNT(*) FILTER (WHERE status = 'COMPLETED') AS completed,
          COUNT(*) FILTER (WHERE status = 'FAILED') AS failed
        FROM jobs
        WHERE completed_at >= ${twentyFourHoursAgo}
          AND status IN ('COMPLETED', 'FAILED')
        GROUP BY date_trunc('hour', completed_at)
        ORDER BY hour ASC
      `;
      throughput = rows.map((r) => ({
        hour: r.hour.toISOString(),
        completed: Number(r.completed),
        failed: Number(r.failed),
      }));
    } else {
      const rows = await prisma.$queryRaw<
        Array<{ hour: Date; completed: bigint; failed: bigint }>
      >`
        SELECT
          date_trunc('hour', j.completed_at) AS hour,
          COUNT(*) FILTER (WHERE j.status = 'COMPLETED') AS completed,
          COUNT(*) FILTER (WHERE j.status = 'FAILED') AS failed
        FROM jobs j
        INNER JOIN projects p ON j.project_id = p.id
        INNER JOIN org_memberships om ON p.organization_id = om.organization_id
        WHERE j.completed_at >= ${twentyFourHoursAgo}
          AND j.status IN ('COMPLETED', 'FAILED')
          AND om.user_id = ${req.userId!}::uuid
        GROUP BY date_trunc('hour', j.completed_at)
        ORDER BY hour ASC
      `;
      throughput = rows.map((r) => ({
        hour: r.hour.toISOString(),
        completed: Number(r.completed),
        failed: Number(r.failed),
      }));
    }

    res.json(throughput);
  } catch (err) {
    next(err);
  }
});

// ── Queue breakdown ────────────────────────────────────────────────
router.get("/queues", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const isAdmin = req.userRole === "ADMIN";

    const where = isAdmin
      ? {}
      : { project: { organization: { members: { some: { userId: req.userId! } } } } };

    const queues = await prisma.queue.findMany({
      where,
      select: {
        id: true,
        name: true,
        isPaused: true,
        concurrencyLimit: true,
        project: { select: { name: true } },
        _count: { select: { jobs: true } },
      },
      orderBy: { name: "asc" },
    });

    const result = await Promise.all(
      queues.map(async (q) => {
        const [queued, running, completed, failed] = await Promise.all([
          prisma.job.count({ where: { queueId: q.id, status: "QUEUED" } }),
          prisma.job.count({ where: { queueId: q.id, status: { in: ["RUNNING", "CLAIMED"] } } }),
          prisma.job.count({ where: { queueId: q.id, status: "COMPLETED" } }),
          prisma.job.count({ where: { queueId: q.id, status: "FAILED" } }),
        ]);
        return {
          ...q,
          stats: { queued, running, completed, failed, total: q._count.jobs },
        };
      })
    );

    res.json(result);
  } catch (err) {
    next(err);
  }
});

// ── Worker overview ────────────────────────────────────────────────
router.get("/workers", async (_req: Request, res: Response, next: NextFunction) => {
  try {
    const workers = await prisma.worker.findMany({
      select: {
        id: true,
        hostname: true,
        pid: true,
        isAlive: true,
        startedAt: true,
        lastHeartbeat: true,
        version: true,
      },
      orderBy: { lastHeartbeat: "desc" },
    });

    const result = await Promise.all(
      workers.map(async (w) => {
        const activeJobs = await prisma.job.count({
          where: { claimedBy: w.id, status: { in: ["CLAIMED", "RUNNING"] } },
        });
        const completedJobs = await prisma.jobExecution.count({
          where: { workerId: w.id, status: "completed" },
        });
        const failedJobs = await prisma.jobExecution.count({
          where: { workerId: w.id, status: "failed" },
        });

        // Alive workers: last 30 min of dense data. Dead workers: last 24h so graph shows something.
        const heartbeatWindow = w.isAlive ? 30 * 60_000 : 24 * 60 * 60_000;
        const recentHeartbeats = await prisma.workerHeartbeat.findMany({
          where: {
            workerId: w.id,
            timestamp: { gte: new Date(Date.now() - heartbeatWindow) },
          },
          select: { timestamp: true, activeJobs: true },
          orderBy: { timestamp: "asc" },
          take: 120,
        });

        return {
          ...w,
          activeJobs,
          completedJobs,
          failedJobs,
          recentHeartbeats,
        };
      })
    );

    res.json(result);
  } catch (err) {
    next(err);
  }
});

// ── Global Config Toggles ──────────────────────────────────────────
router.get("/sharding", async (req: Request, res: Response, next: NextFunction) => {
  try {
    if (req.userRole !== "ADMIN") throw createAppError(403, "FORBIDDEN", "Admins only");
    res.json({ shardingEnabled: isShardingEnabled() });
  } catch (err) {
    next(err);
  }
});

router.post("/sharding", async (req: Request, res: Response, next: NextFunction) => {
  try {
    if (req.userRole !== "ADMIN") throw createAppError(403, "FORBIDDEN", "Admins only");
    
    const { enabled } = req.body;
    await prisma.systemSetting.upsert({
      where: { key: "queue_sharding" },
      create: { key: "queue_sharding", value: enabled },
      update: { value: enabled },
    });

    setShardingEnabled(enabled);
    res.json({ message: "Sharding configuration updated", shardingEnabled: enabled });
  } catch (err) {
    next(err);
  }
});

// ── System Metrics Export ────────────────────────────────────────
router.get("/export", async (req: Request, res: Response, next: NextFunction) => {
  try {
    if (req.userRole !== "ADMIN") throw createAppError(403, "FORBIDDEN", "Admins only");

    const queues = await prisma.queue.findMany({
      select: { id: true, name: true }
    });

    const exportData = await Promise.all(
      queues.map(async (q) => {
        // Calculate queue failure rates
        const completed = await prisma.job.count({ where: { queueId: q.id, status: "COMPLETED" } });
        const failed = await prisma.job.count({ where: { queueId: q.id, status: "FAILED" } });
        const total = completed + failed;
        const failureRate = total > 0 ? failed / total : 0;

        // Calculate average processing latency
        const execStats = await prisma.jobExecution.aggregate({
          where: { job: { queueId: q.id }, status: "completed" },
          _avg: { durationMs: true },
        });

        return {
          queueId: q.id,
          queueName: q.name,
          failureRate: parseFloat(failureRate.toFixed(4)),
          averageProcessingLatencyMs: execStats._avg.durationMs ? Math.round(execStats._avg.durationMs) : null,
        };
      })
    );

    res.setHeader("Content-Type", "application/json");
    res.setHeader("Content-Disposition", 'attachment; filename="telemetry-export.json"');
    res.send(JSON.stringify({ timestamp: new Date().toISOString(), queues: exportData }, null, 2));
  } catch (err) {
    next(err);
  }
});

export default router;
