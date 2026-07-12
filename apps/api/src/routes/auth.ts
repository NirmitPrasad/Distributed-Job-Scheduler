import { Router, Request, Response, NextFunction } from "express";
import bcrypt from "bcryptjs";
import prisma from "@codity/db";
import { RegisterSchema, LoginSchema } from "@codity/shared";
import { validate, createAppError } from "../lib/errors.js";
import { generateTokens } from "../lib/auth.js";

const router = Router();

router.post("/register", validate(RegisterSchema), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { email, password, name } = req.body;

    const existing = await prisma.user.findUnique({ where: { email } });
    if (existing) {
      throw createAppError(409, "EMAIL_EXISTS", "An account with this email already exists");
    }

    const passwordHash = await bcrypt.hash(password, 12);
    const user = await prisma.user.create({
      data: { email, passwordHash, name },
    });

    const tokens = generateTokens(user.id, user.email, user.role as "ADMIN" | "USER", []);

    res.status(201).json({
      user: { id: user.id, email: user.email, name: user.name, role: user.role },
      ...tokens,
    });
  } catch (err) {
    next(err);
  }
});

router.post("/login", validate(LoginSchema), async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { email, password } = req.body;

    const user = await prisma.user.findUnique({ where: { email } });
    if (!user) {
      throw createAppError(401, "INVALID_CREDENTIALS", "Invalid email or password");
    }

    const valid = await bcrypt.compare(password, user.passwordHash);
    if (!valid) {
      throw createAppError(401, "INVALID_CREDENTIALS", "Invalid email or password");
    }

    const memberships = await prisma.orgMembership.findMany({
      where: { userId: user.id },
      select: { organizationId: true },
    });

    const orgIds = memberships.map((m) => m.organizationId);
    const tokens = generateTokens(user.id, user.email, user.role as "ADMIN" | "USER", orgIds);

    res.json({
      user: { id: user.id, email: user.email, name: user.name, role: user.role },
      ...tokens,
    });
  } catch (err) {
    next(err);
  }
});

export default router;
