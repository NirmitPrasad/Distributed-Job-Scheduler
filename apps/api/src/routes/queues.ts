import { Router, Request, Response, NextFunction } from "express";
import prisma from "@codity/db";
import { CreateQueueSchema, UpdateQueueSchema } from "@codity/shared";
import { validate, createAppError } from "../lib/errors.js";
import { authenticate, verifyQueueAccess } from "../lib/auth.js";

const router = Router();

router.use(authenticate);

router.post("/", validate(CreateQueueSchema), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { projectId, ...queueData } = req.body;

    const project = await prisma.project.findUnique({ where: { id: projectId } });
    if (!project) {
      throw createAppError(404, "PROJECT_NOT_FOUND", "Project not found");
    }

    const membership = await prisma.orgMembership.findFirst({
      where: { userId: req.userId!, organizationId: project.organizationId },
    });
    if (!membership) {
      throw createAppError(403, "FORBIDDEN", "You are not a member of this organization");
    }

    const existing = await prisma.queue.findFirst({
      where: { projectId, name: queueData.name },
    });
    if (existing) {
      throw createAppError(409, "QUEUE_EXISTS", "A queue with this name already exists in this project");
    }

    const queue = await prisma.queue.create({
      data: { projectId, ...queueData },
    });

    res.status(201).json(queue);
  } catch (err) {
    next(err);
  }
});

router.get("/", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const projectId = req.query.projectId as string | undefined;

    const where = projectId
      ? { project: { id: projectId, organization: { members: { some: { userId: req.userId! } } } } }
      : { project: { organization: { members: { some: { userId: req.userId! } } } } };

    const queues = await prisma.queue.findMany({
      where,
      include: {
        project: { select: { id: true, name: true, slug: true } },
        _count: {
          select: {
            jobs: { where: { status: "QUEUED" } },
          },
        },
      },
      orderBy: [{ priority: "desc" }, { name: "asc" }],
    });

    res.json(queues);
  } catch (err) {
    next(err);
  }
});

router.get("/:id", async (req: Request, res: Response, next: NextFunction) => {
  try {
    await verifyQueueAccess(req, req.params.id as string);

    const queue = await prisma.queue.findUnique({
      where: { id: req.params.id as string },
      include: {
        project: { select: { id: true, name: true, organizationId: true } },
        _count: {
          select: {
            jobs: true,
          },
        },
      },
    });

    if (!queue) {
      throw createAppError(404, "NOT_FOUND", "Queue not found");
    }

    res.json(queue);
  } catch (err) {
    next(err);
  }
});

router.patch("/:id", validate(UpdateQueueSchema), async (req: Request, res: Response, next: NextFunction) => {
  try {
    await verifyQueueAccess(req, req.params.id as string);

    const queue = await prisma.queue.findUnique({ where: { id: req.params.id as string } });
    if (!queue) {
      throw createAppError(404, "NOT_FOUND", "Queue not found");
    }

    const updated = await prisma.queue.update({
      where: { id: req.params.id as string },
      data: req.body,
    });

    res.json(updated);
  } catch (err) {
    next(err);
  }
});

router.post("/:id/pause", async (req: Request, res: Response, next: NextFunction) => {
  try {
    await verifyQueueAccess(req, req.params.id as string);

    const queue = await prisma.queue.findUnique({ where: { id: req.params.id as string } });
    if (!queue) {
      throw createAppError(404, "NOT_FOUND", "Queue not found");
    }

    const updated = await prisma.queue.update({
      where: { id: req.params.id as string },
      data: { isPaused: true },
    });

    res.json(updated);
  } catch (err) {
    next(err);
  }
});

router.post("/:id/resume", async (req: Request, res: Response, next: NextFunction) => {
  try {
    await verifyQueueAccess(req, req.params.id as string);

    const queue = await prisma.queue.findUnique({ where: { id: req.params.id as string } });
    if (!queue) {
      throw createAppError(404, "NOT_FOUND", "Queue not found");
    }

    const updated = await prisma.queue.update({
      where: { id: req.params.id as string },
      data: { isPaused: false },
    });

    res.json(updated);
  } catch (err) {
    next(err);
  }
});

router.get("/:id/stats", async (req: Request, res: Response, next: NextFunction) => {
  try {
    await verifyQueueAccess(req, req.params.id as string);

    const queueId = req.params.id as string;

    const [queued, running, completed, failed, deadLetter, recentCompleted] = await Promise.all([
      prisma.job.count({ where: { queueId, status: "QUEUED" } }),
      prisma.job.count({ where: { queueId, status: { in: ["CLAIMED", "RUNNING"] } } }),
      prisma.job.count({ where: { queueId, status: "COMPLETED" } }),
      prisma.job.count({ where: { queueId, status: "FAILED" } }),
      prisma.deadLetterQueueEntry.count({ where: { queueId } }),
      prisma.job.count({
        where: {
          queueId,
          status: "COMPLETED",
          completedAt: { gte: new Date(Date.now() - 60_000) },
        },
      }),
    ]);

    res.json({
      queueId,
      queuedCount: queued,
      runningCount: running,
      completedCount: completed,
      failedCount: failed,
      deadLetterCount: deadLetter,
      throughputPerMinute: recentCompleted,
    });
  } catch (err) {
    next(err);
  }
});

export default router;
