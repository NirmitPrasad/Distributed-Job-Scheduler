import { z } from "zod";
import { JobStatus, JobType, OrgRole, RetryStrategy } from "./enums.js";

// ──────────────────────────────────────────────────────────────────
// Auth
// ──────────────────────────────────────────────────────────────────

export const RegisterSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8).max(128),
  name: z.string().min(1).max(100).optional(),
});

export const LoginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

export const RefreshTokenSchema = z.object({
  refreshToken: z.string().min(1),
});

export type RegisterInput = z.infer<typeof RegisterSchema>;
export type LoginInput = z.infer<typeof LoginSchema>;

// ──────────────────────────────────────────────────────────────────
// Organizations
// ──────────────────────────────────────────────────────────────────

export const CreateOrgSchema = z.object({
  name: z.string().min(1).max(100),
  slug: z.string().min(1).max(100).regex(/^[a-z0-9-]+$/),
});

export const AddMemberSchema = z.object({
  email: z.string().email(),
  role: z.nativeEnum(OrgRole).default(OrgRole.MEMBER),
});

// ──────────────────────────────────────────────────────────────────
// Projects
// ──────────────────────────────────────────────────────────────────

export const CreateProjectSchema = z.object({
  organizationId: z.string().uuid(),
  name: z.string().min(1).max(100),
  slug: z.string().min(1).max(100).regex(/^[a-z0-9-]+$/),
  description: z.string().max(500).optional(),
});

// ──────────────────────────────────────────────────────────────────
// Queues
// ──────────────────────────────────────────────────────────────────

export const CreateQueueSchema = z.object({
  projectId: z.string().uuid(),
  name: z.string().min(1).max(100),
  description: z.string().max(500).optional(),
  concurrencyLimit: z.number().int().min(1).max(1000).default(1),
  priority: z.number().int().min(0).max(100).default(0),
  retryStrategy: z.nativeEnum(RetryStrategy).default(RetryStrategy.EXPONENTIAL_BACKOFF),
  maxRetries: z.number().int().min(0).max(100).default(3),
  retryBaseDelayMs: z.number().int().min(100).max(300000).default(1000),
  retryMaxDelayMs: z.number().int().min(1000).max(3600000).default(60000),
});

export const UpdateQueueSchema = CreateQueueSchema.partial().omit({ projectId: true });

// ──────────────────────────────────────────────────────────────────
// Jobs
// ──────────────────────────────────────────────────────────────────

export const CreateJobSchema = z.object({
  queueId: z.string().uuid(),
  type: z.nativeEnum(JobType).default(JobType.IMMEDIATE),
  payload: z.record(z.unknown()).optional(),
  metadata: z.record(z.unknown()).optional(),
  priority: z.number().int().min(0).max(100).default(0),
  scheduledAt: z.string().datetime().optional(),
  cronExpression: z.string().max(100).optional(),
  idempotencyKey: z.string().max(255).optional(),
  maxRetries: z.number().int().min(0).max(100).optional(),
  delaySeconds: z.number().int().min(1).max(86400).optional(),
  dependencies: z.array(z.string().uuid()).optional(),
});

export const CreateBatchSchema = z.object({
  queueId: z.string().uuid(),
  jobs: z.array(
    z.object({
      payload: z.record(z.unknown()).optional(),
      metadata: z.record(z.unknown()).optional(),
      priority: z.number().int().min(0).max(100).default(0),
    })
  ).min(1).max(100),
});

export const RetryJobSchema = z.object({
  jobId: z.string().uuid(),
});

export const JobFilterSchema = z.object({
  queueId: z.string().uuid().optional(),
  projectId: z.string().uuid().optional(),
  status: z.nativeEnum(JobStatus).optional(),
  type: z.nativeEnum(JobType).optional(),
  from: z.string().datetime().optional(),
  to: z.string().datetime().optional(),
  cursor: z.string().uuid().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

// ──────────────────────────────────────────────────────────────────
// Workers
// ──────────────────────────────────────────────────────────────────

export const HeartbeatSchema = z.object({
  activeJobs: z.number().int().min(0).default(0),
  metadata: z.record(z.unknown()).optional(),
});

// ──────────────────────────────────────────────────────────────────
// Pagination
// ──────────────────────────────────────────────────────────────────

export const PaginationSchema = z.object({
  cursor: z.string().uuid().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export type PaginatedResponse<T> = {
  data: T[];
  nextCursor: string | null;
  hasMore: boolean;
};
