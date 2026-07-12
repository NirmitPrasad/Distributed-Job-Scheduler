import { Router, Request, Response, NextFunction } from "express";
import prisma from "@codity/db";
import { CreateProjectSchema } from "@codity/shared";
import { validate, createAppError } from "../lib/errors.js";
import { authenticate } from "../lib/auth.js";

const router = Router();

router.use(authenticate);

router.post("/", validate(CreateProjectSchema), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { organizationId, name, slug, description } = req.body;

    const membership = await prisma.orgMembership.findFirst({
      where: { userId: req.userId!, organizationId },
    });
    if (!membership) {
      throw createAppError(403, "FORBIDDEN", "You are not a member of this organization");
    }

    const existing = await prisma.project.findFirst({
      where: { organizationId, slug },
    });
    if (existing) {
      throw createAppError(409, "SLUG_EXISTS", "A project with this slug already exists in this organization");
    }

    const project = await prisma.project.create({
      data: { organizationId, name, slug, description },
    });

    res.status(201).json(project);
  } catch (err) {
    next(err);
  }
});

router.get("/", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const projects = await prisma.project.findMany({
      where: {
        organization: {
          members: { some: { userId: req.userId! } },
        },
      },
      include: {
        organization: { select: { id: true, name: true, slug: true } },
        _count: { select: { queues: true } },
      },
      orderBy: { createdAt: "desc" },
    });
    res.json(projects);
  } catch (err) {
    next(err);
  }
});

router.get("/:id", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const project = await prisma.project.findUnique({
      where: { id: req.params.id as string },
      include: {
        organization: { select: { id: true, name: true } },
        queues: {
          include: {
            _count: {
              select: { jobs: true },
            },
          },
        },
      },
    });

    if (!project) {
      throw createAppError(404, "NOT_FOUND", "Project not found");
    }

    const membership = await prisma.orgMembership.findFirst({
      where: { userId: req.userId!, organizationId: project.organizationId },
    });
    if (!membership) {
      throw createAppError(403, "FORBIDDEN", "You are not a member of this organization");
    }

    res.json(project);
  } catch (err) {
    next(err);
  }
});

router.delete("/:id", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const project = await prisma.project.findUnique({
      where: { id: req.params.id as string },
    });

    if (!project) {
      throw createAppError(404, "NOT_FOUND", "Project not found");
    }

    const membership = await prisma.orgMembership.findFirst({
      where: { userId: req.userId!, organizationId: project.organizationId },
    });
    if (!membership || membership.role === "MEMBER") {
      throw createAppError(403, "FORBIDDEN", "Only owners and admins can delete projects");
    }

    // Check for active jobs
    const activeJobs = await prisma.job.count({
      where: {
        projectId: project.id,
        status: { in: ["QUEUED", "SCHEDULED", "CLAIMED", "RUNNING"] },
      },
    });
    if (activeJobs > 0) {
      throw createAppError(409, "ACTIVE_JOBS", `Cannot delete project with ${activeJobs} active jobs`);
    }

    await prisma.project.delete({ where: { id: project.id } });
    res.status(204).end();
  } catch (err) {
    next(err);
  }
});

export default router;
