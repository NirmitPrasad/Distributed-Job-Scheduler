// ──────────────────────────────────────────────────────────────────
// Enums — mirrors Prisma enums for use in shared packages/APIs
// ──────────────────────────────────────────────────────────────────

export enum UserRole {
  ADMIN = "ADMIN",
  USER = "USER",
}

export enum OrgRole {
  OWNER = "OWNER",
  ADMIN = "ADMIN",
  MEMBER = "MEMBER",
}

export enum JobStatus {
  QUEUED = "QUEUED",
  SCHEDULED = "SCHEDULED",
  CLAIMED = "CLAIMED",
  RUNNING = "RUNNING",
  COMPLETED = "COMPLETED",
  FAILED = "FAILED",
  DEAD_LETTER = "DEAD_LETTER",
  BLOCKED = "BLOCKED",
}

export enum JobType {
  IMMEDIATE = "IMMEDIATE",
  DELAYED = "DELAYED",
  SCHEDULED = "SCHEDULED",
  RECURRING = "RECURRING",
  BATCH = "BATCH",
}

export enum RetryStrategy {
  FIXED_DELAY = "FIXED_DELAY",
  LINEAR_BACKOFF = "LINEAR_BACKOFF",
  EXPONENTIAL_BACKOFF = "EXPONENTIAL_BACKOFF",
}
