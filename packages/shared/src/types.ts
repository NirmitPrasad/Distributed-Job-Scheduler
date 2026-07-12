// ──────────────────────────────────────────────────────────────────
// Types — shared TypeScript types
// ──────────────────────────────────────────────────────────────────

export interface JwtPayload {
  sub: string; // user ID
  email: string;
  role: "ADMIN" | "USER";
  orgIds: string[];
}

export interface AuthTokens {
  accessToken: string;
  refreshToken: string;
}

export interface AppError {
  code: string;
  message: string;
  statusCode: number;
  details?: unknown;
}

export interface RequestContext {
  requestId: string;
  userId?: string;
  orgId?: string;
}

export interface WorkerInfo {
  id: string;
  hostname: string;
  pid: number;
  startedAt: string;
  lastHeartbeat: string;
  isAlive: boolean;
}

export interface QueueStats {
  queueId: string;
  queuedCount: number;
  runningCount: number;
  completedCount: number;
  failedCount: number;
  deadLetterCount: number;
  throughputPerMinute: number;
  activeWorkers: number;
}

export interface JobTimelineEvent {
  status: string;
  timestamp: string;
  workerId?: string;
  reason?: string;
  durationMs?: number;
}
