import { Router, Request, Response, NextFunction } from "express";
import prisma from "@codity/db";
import { CreateOrgSchema, AddMemberSchema } from "@codity/shared";
import { validate, createAppError } from "../lib/errors.js";
import { authenticate } from "../lib/auth.js";

const router = Router();

router.use(authenticate);

router.post("/", validate(CreateOrgSchema), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { name, slug } = req.body;

    const existing = await prisma.organization.findUnique({ where: { slug } });
    if (existing) {
      throw createAppError(409, "SLUG_EXISTS", "An organization with this slug already exists");
    }

    const org = await prisma.organization.create({
      data: {
        name,
        slug,
        members: {
          create: { userId: req.userId!, role: "OWNER" },
        },
      },
      include: { members: true },
    });

    res.status(201).json(org);
  } catch (err) {
    next(err);
  }
});

router.get("/", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const orgs = await prisma.organization.findMany({
      where: { members: { some: { userId: req.userId! } } },
      include: {
        members: { include: { user: { select: { id: true, email: true, name: true } } } },
        _count: { select: { projects: true } },
      },
    });
    res.json(orgs);
  } catch (err) {
    next(err);
  }
});

router.get("/:id", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const membership = await prisma.orgMembership.findFirst({
      where: { userId: req.userId!, organizationId: req.params.id as string },
    });
    if (!membership) {
      throw createAppError(403, "FORBIDDEN", "You are not a member of this organization");
    }

    const org = await prisma.organization.findUnique({
      where: { id: req.params.id as string },
      include: {
        members: { include: { user: { select: { id: true, email: true, name: true } } } },
        projects: { include: { _count: { select: { queues: true } } } },
      },
    });

    if (!org) {
      throw createAppError(404, "NOT_FOUND", "Organization not found");
    }

    res.json(org);
  } catch (err) {
    next(err);
  }
});

router.post("/:id/members", validate(AddMemberSchema), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { email, role } = req.body;
    const orgId = req.params.id as string;

    const callerMembership = await prisma.orgMembership.findFirst({
      where: { userId: req.userId!, organizationId: orgId },
    });
    if (!callerMembership || (callerMembership.role !== "OWNER" && callerMembership.role !== "ADMIN")) {
      throw createAppError(403, "FORBIDDEN", "Only owners and admins can add members");
    }

    const user = await prisma.user.findUnique({ where: { email } });
    if (!user) {
      throw createAppError(404, "USER_NOT_FOUND", "No user found with this email");
    }

    const existing = await prisma.orgMembership.findFirst({
      where: { userId: user.id, organizationId: orgId },
    });
    if (existing) {
      throw createAppError(409, "ALREADY_MEMBER", "User is already a member of this organization");
    }

    const membership = await prisma.orgMembership.create({
      data: { userId: user.id, organizationId: orgId, role },
      include: { user: { select: { id: true, email: true, name: true } } },
    });

    res.status(201).json(membership);
  } catch (err) {
    next(err);
  }
});

export default router;
