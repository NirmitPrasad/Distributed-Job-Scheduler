import { Router, Request, Response, NextFunction } from "express";
import prisma, { shards, isShardingEnabled } from "@codity/db";
import { authenticate } from "../lib/auth.js";
import { createAppError } from "../lib/errors.js";

const router = Router();

router.use(authenticate);

router.get("/", async (_req: Request, res: Response, next: NextFunction) => {
  try {
    const workers = await prisma.worker.findMany({
      orderBy: { lastHeartbeat: "desc" },
      include: {
        _count: { select: { jobs: { where: { status: { in: ["CLAIMED", "RUNNING"] } } } } },
      },
    });
    res.json(workers);
  } catch (err) {
    next(err);
  }
});

router.get("/:id", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const worker = await prisma.worker.findUnique({
      where: { id: req.params.id as string },
      include: {
        heartbeats: { orderBy: { timestamp: "desc" }, take: 10 },
        jobs: {
          where: { status: { in: ["CLAIMED", "RUNNING"] } },
          select: { id: true, queueName: true, status: true, claimedAt: true },
        },
      },
    });

    if (!worker) {
      res.status(404).json({ error: { code: "NOT_FOUND", message: "Worker not found" } });
      return;
    }

    res.json(worker);
  } catch (err) {
    next(err);
  }
});

router.post("/:id/evict", async (req: Request, res: Response, next: NextFunction) => {
  try {
    if (req.userRole !== "ADMIN") {
      throw createAppError(403, "FORBIDDEN", "Only admins can evict workers");
    }

    const workerId = req.params.id as string;
    
    await prisma.worker.update({
      where: { id: workerId },
      data: { isAlive: false },
    });

    let totalRequeued = 0;
    const shardsToReset = isShardingEnabled() ? shards : [shards[0]];

    for (const shard of shardsToReset) {
      const resetJobs = await shard.job.updateMany({
        where: {
          claimedBy: workerId,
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

    res.json({ message: "Worker evicted successfully", requeuedJobs: totalRequeued });
  } catch (err) {
    next(err);
  }
});

export default router;
