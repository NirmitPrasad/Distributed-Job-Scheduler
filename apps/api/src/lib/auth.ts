import { Request, Response, NextFunction } from "express";
import jwt from "jsonwebtoken";
import { config } from "./config.js";
import { createAppError } from "./errors.js";
import { JwtPayload } from "@codity/shared";
import prisma from "@codity/db";

declare global {
  namespace Express {
    interface Request {
      userId?: string;
      userRole?: "ADMIN" | "USER";
      orgId?: string;
    }
  }
}

export function authenticate(req: Request, _res: Response, next: NextFunction) {
  const authHeader = req.headers.authorization;
  if (!authHeader?.startsWith("Bearer ")) {
    return next(createAppError(401, "UNAUTHORIZED", "Missing or invalid authorization header"));
  }

  const token = authHeader.slice(7);
  try {
    const payload = jwt.verify(token, config.jwtAccessSecret) as JwtPayload;
    req.userId = payload.sub;
    req.userRole = payload.role;
    if (payload.orgIds?.length) {
      req.orgId = payload.orgIds[0];
    }
    next();
  } catch {
    next(createAppError(401, "UNAUTHORIZED", "Invalid or expired token"));
  }
}

export function generateTokens(userId: string, email: string, role: "ADMIN" | "USER", orgIds: string[]) {
  const accessToken = jwt.sign(
    { sub: userId, email, role, orgIds } satisfies JwtPayload,
    config.jwtAccessSecret,
    { expiresIn: config.jwtAccessExpiry } as jwt.SignOptions
  );

  const refreshToken = jwt.sign(
    { sub: userId, type: "refresh" },
    config.jwtRefreshSecret,
    { expiresIn: config.jwtRefreshExpiry } as jwt.SignOptions
  );

  return { accessToken, refreshToken };
}

export function requireAdmin(req: Request, _res: Response, next: NextFunction) {
  if (req.userRole !== "ADMIN") {
    return next(createAppError(403, "FORBIDDEN", "Admin access required"));
  }
  next();
}

export async function getUserProjectIds(userId: string): Promise<string[]> {
  const projects = await prisma.project.findMany({
    where: { organization: { members: { some: { userId } } } },
    select: { id: true },
  });
  return projects.map((p) => p.id);
}

export async function verifyProjectAccess(req: Request, projectId: string): Promise<void> {
  if (req.userRole === "ADMIN") return;
  const hasAccess = await prisma.orgMembership.findFirst({
    where: {
      userId: req.userId!,
      organization: { projects: { some: { id: projectId } } },
    },
  });
  if (!hasAccess) {
    throw createAppError(403, "FORBIDDEN", "You do not have access to this resource");
  }
}

export async function verifyQueueAccess(req: Request, queueId: string): Promise<void> {
  if (req.userRole === "ADMIN") return;
  const queue = await prisma.queue.findUnique({
    where: { id: queueId },
    select: { projectId: true },
  });
  if (!queue) {
    throw createAppError(404, "NOT_FOUND", "Queue not found");
  }
  await verifyProjectAccess(req, queue.projectId);
}

export async function verifyJobAccess(req: Request, jobId: string): Promise<void> {
  if (req.userRole === "ADMIN") return;
  const job = await prisma.job.findUnique({
    where: { id: jobId },
    select: { projectId: true },
  });
  if (!job) {
    throw createAppError(404, "NOT_FOUND", "Job not found");
  }
  await verifyProjectAccess(req, job.projectId);
}
