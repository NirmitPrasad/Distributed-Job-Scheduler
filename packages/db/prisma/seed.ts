/**
 * Codity — Database Seed Script
 *
 * Generates realistic historical data so the dashboard looks populated
 * on first boot. Creates users, orgs, projects, queues, ~200 jobs with
 * execution histories spread over the last 24 hours, worker heartbeats,
 * and dead letter queue entries.
 *
 * Run: npm run db:seed --workspace=packages/db
 */
import { PrismaClient, JobStatus, JobType, RetryStrategy, OrgRole, UserRole } from "@prisma/client";
import bcrypt from "bcryptjs";

const prisma = new PrismaClient();

// ── Helpers ──────────────────────────────────────────────────────

function randomBetween(min: number, max: number): number {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

function randomChoice<T>(arr: T[]): T {
  return arr[Math.floor(Math.random() * arr.length)];
}

function hoursAgo(h: number): Date {
  return new Date(Date.now() - h * 3600_000);
}

function minutesAgo(m: number): Date {
  return new Date(Date.now() - m * 60_000);
}

// Deterministic IDs for cross-referencing during seed
const userId1 = "a0000001-0000-4000-a000-000000000001";
const userId2 = "a0000002-0000-4000-a000-000000000002";
const orgId1 = "b0000001-0000-4000-b000-000000000001";
const orgId2 = "b0000002-0000-4000-b000-000000000002";
const projId1 = "c0000001-0000-4000-c000-000000000001";
const projId2 = "c0000002-0000-4000-c000-000000000002";
const projId3 = "c0000003-0000-4000-c000-000000000003";
const workerId1 = "d0000001-0000-4000-d000-000000000001";
const workerId2 = "d0000002-0000-4000-d000-000000000002";
const workerId3 = "d0000003-0000-4000-d000-000000000003";

const queueIds: Record<string, string> = {};

// ── Main ─────────────────────────────────────────────────────────

async function main() {
  console.log("Seeding database...");

  // Clean existing data (order matters for FK constraints)
  console.log("  Cleaning existing data...");
  await prisma.deadLetterQueueEntry.deleteMany();
  await prisma.workerHeartbeat.deleteMany();
  await prisma.jobLog.deleteMany();
  await prisma.retryHistory.deleteMany();
  await prisma.jobExecution.deleteMany();
  await prisma.job.deleteMany();
  await prisma.worker.deleteMany();
  await prisma.queue.deleteMany();
  await prisma.project.deleteMany();
  await prisma.orgMembership.deleteMany();
  await prisma.organization.deleteMany();
  await prisma.user.deleteMany();

  // ── Users ──────────────────────────────────────────────────────
  console.log("  Creating users...");
  const passwordHash = await bcrypt.hash("password123", 12);

  await prisma.user.createMany({
    data: [
      { id: userId1, email: "admin@system.com", passwordHash, name: "Alex Admin", role: UserRole.ADMIN },
      { id: userId2, email: "developer@project.com", passwordHash, name: "Sam Developer", role: UserRole.USER },
    ],
  });

  // ── Organizations ──────────────────────────────────────────────
  console.log("  Creating organizations...");
  await prisma.organization.createMany({
    data: [
      { id: orgId1, name: "Acme Corp", slug: "acme-corp" },
      { id: orgId2, name: "Side Project Labs", slug: "side-project-labs" },
    ],
  });

  await prisma.orgMembership.createMany({
    data: [
      { userId: userId1, organizationId: orgId1, role: OrgRole.OWNER },
      { userId: userId2, organizationId: orgId1, role: OrgRole.ADMIN },
      { userId: userId2, organizationId: orgId2, role: OrgRole.OWNER },
    ],
  });

  // ── Projects ───────────────────────────────────────────────────
  console.log("  Creating projects...");
  await prisma.project.createMany({
    data: [
      { id: projId1, organizationId: orgId1, name: "E-Commerce Platform", slug: "ecommerce", description: "Order processing, payment, and inventory jobs" },
      { id: projId2, organizationId: orgId1, name: "Analytics Pipeline", slug: "analytics", description: "Data aggregation, reporting, and ML training jobs" },
      { id: projId3, organizationId: orgId2, name: "Notification Service", slug: "notifications", description: "Email, SMS, and push notification delivery" },
    ],
  });

  // ── Queues ─────────────────────────────────────────────────────
  console.log("  Creating queues...");
  const queueDefs = [
    // E-Commerce queues
    { key: "order-processing", projectId: projId1, name: "order-processing", concurrencyLimit: 10, priority: 10, retryStrategy: RetryStrategy.EXPONENTIAL_BACKOFF, maxRetries: 5, retryBaseDelayMs: 1000, retryMaxDelayMs: 120000 },
    { key: "payment-charge", projectId: projId1, name: "payment-charge", concurrencyLimit: 5, priority: 20, retryStrategy: RetryStrategy.EXPONENTIAL_BACKOFF, maxRetries: 3, retryBaseDelayMs: 2000, retryMaxDelayMs: 60000 },
    { key: "inventory-sync", projectId: projId1, name: "inventory-sync", concurrencyLimit: 3, priority: 5, retryStrategy: RetryStrategy.LINEAR_BACKOFF, maxRetries: 4, retryBaseDelayMs: 5000, retryMaxDelayMs: 30000 },
    { key: "email-receipt", projectId: projId1, name: "email-receipt", concurrencyLimit: 15, priority: 1, retryStrategy: RetryStrategy.FIXED_DELAY, maxRetries: 3, retryBaseDelayMs: 3000, retryMaxDelayMs: 30000 },
    // Analytics queues
    { key: "data-aggregation", projectId: projId2, name: "data-aggregation", concurrencyLimit: 2, priority: 5, retryStrategy: RetryStrategy.EXPONENTIAL_BACKOFF, maxRetries: 3, retryBaseDelayMs: 5000, retryMaxDelayMs: 300000 },
    { key: "report-generation", projectId: projId2, name: "report-generation", concurrencyLimit: 4, priority: 3, retryStrategy: RetryStrategy.EXPONENTIAL_BACKOFF, maxRetries: 2, retryBaseDelayMs: 10000, retryMaxDelayMs: 60000 },
    { key: "ml-training", projectId: projId2, name: "ml-training", concurrencyLimit: 1, priority: 1, retryStrategy: RetryStrategy.FIXED_DELAY, maxRetries: 1, retryBaseDelayMs: 60000, retryMaxDelayMs: 60000, isPaused: true },
    // Notification queues
    { key: "email-send", projectId: projId3, name: "email-send", concurrencyLimit: 20, priority: 8, retryStrategy: RetryStrategy.EXPONENTIAL_BACKOFF, maxRetries: 5, retryBaseDelayMs: 1000, retryMaxDelayMs: 30000 },
    { key: "sms-send", projectId: projId3, name: "sms-send", concurrencyLimit: 10, priority: 10, retryStrategy: RetryStrategy.EXPONENTIAL_BACKOFF, maxRetries: 3, retryBaseDelayMs: 2000, retryMaxDelayMs: 60000 },
    { key: "push-notifications", projectId: projId3, name: "push-notifications", concurrencyLimit: 30, priority: 5, retryStrategy: RetryStrategy.LINEAR_BACKOFF, maxRetries: 2, retryBaseDelayMs: 1000, retryMaxDelayMs: 10000 },
  ];

  for (let i = 0; i < queueDefs.length; i++) {
    const q = queueDefs[i];
    const id = `e0000000-0000-4000-8000-${String(i).padStart(12, "0")}`;
    queueIds[q.key] = id;
    await prisma.queue.create({
      data: {
        id,
        projectId: q.projectId,
        name: q.name,
        concurrencyLimit: q.concurrencyLimit,
        priority: q.priority,
        retryStrategy: q.retryStrategy,
        maxRetries: q.maxRetries,
        retryBaseDelayMs: q.retryBaseDelayMs,
        retryMaxDelayMs: q.retryMaxDelayMs,
        isPaused: q.isPaused ?? false,
        description: `${q.name} queue for ${q.projectId === projId1 ? "E-Commerce" : q.projectId === projId2 ? "Analytics" : "Notification"} service`,
      },
    });
  }

  // ── Workers ────────────────────────────────────────────────────
  console.log("  Creating workers...");
  await prisma.worker.createMany({
    data: [
      { id: workerId1, hostname: "worker-node-1", pid: 12001, startedAt: hoursAgo(48), lastHeartbeat: minutesAgo(1), isAlive: true, version: "1.0.0" },
      { id: workerId2, hostname: "worker-node-2", pid: 12002, startedAt: hoursAgo(24), lastHeartbeat: minutesAgo(2), isAlive: true, version: "1.0.0" },
      { id: workerId3, hostname: "worker-node-3", pid: 12003, startedAt: hoursAgo(72), lastHeartbeat: hoursAgo(6), isAlive: false, version: "0.9.0" },
    ],
  });

  // ── Worker Heartbeats (last 2 hours, every 15s) ───────────────
  console.log("  Creating worker heartbeats...");
  const heartbeatData: Array<{ workerId: string; timestamp: Date; activeJobs: number; metadata?: object }> = [];
  const heartbeatWindow = 120; // minutes
  const heartbeatInterval = 0.25; // minutes (15 seconds)

  for (let m = heartbeatWindow; m >= 0; m -= heartbeatInterval) {
    const ts = minutesAgo(m);
    // Worker 1: always active
    heartbeatData.push({
      workerId: workerId1,
      timestamp: ts,
      activeJobs: randomBetween(0, 5),
    });
    // Worker 2: active last 24h
    if (m <= 1440) {
      heartbeatData.push({
        workerId: workerId2,
        timestamp: ts,
        activeJobs: randomBetween(0, 3),
      });
    }
    // Worker 3: only up to 6h ago (dead)
    if (m >= 360) {
      heartbeatData.push({
        workerId: workerId3,
        timestamp: ts,
        activeJobs: randomBetween(0, 2),
      });
    }
  }
  await prisma.workerHeartbeat.createMany({ data: heartbeatData });

  // ── Jobs ───────────────────────────────────────────────────────
  console.log("  Creating jobs with realistic distribution...");

  const statusDistribution: Array<{ status: JobStatus; weight: number }> = [
    { status: JobStatus.COMPLETED, weight: 55 },
    { status: JobStatus.FAILED, weight: 10 },
    { status: JobStatus.QUEUED, weight: 12 },
    { status: JobStatus.RUNNING, weight: 5 },
    { status: JobStatus.CLAIMED, weight: 3 },
    { status: JobStatus.SCHEDULED, weight: 5 },
    { status: JobStatus.DEAD_LETTER, weight: 10 },
  ];

  const typeDistribution: Array<{ type: JobType; weight: number }> = [
    { type: JobType.IMMEDIATE, weight: 60 },
    { type: JobType.DELAYED, weight: 15 },
    { type: JobType.SCHEDULED, weight: 10 },
    { type: JobType.RECURRING, weight: 10 },
    { type: JobType.BATCH, weight: 5 },
  ];

  function pickWeighted<T extends { weight: number }>(items: T[]): T {
    const total = items.reduce((s, i) => s + i.weight, 0);
    let r = Math.random() * total;
    for (const item of items) {
      r -= item.weight;
      if (r <= 0) return item;
    }
    return items[items.length - 1];
  }

  const payloadTemplates: Record<string, Array<object>> = {
    "order-processing": [
      { orderId: "ORD-" + randomBetween(10000, 99999), amount: randomBetween(15, 500), currency: "USD" },
      { orderId: "ORD-" + randomBetween(10000, 99999), items: randomBetween(1, 8), action: "fulfill" },
    ],
    "payment-charge": [
      { paymentId: "PAY-" + randomBetween(100000, 999999), amount: randomBetween(10, 1000), method: "stripe" },
      { paymentId: "PAY-" + randomBetween(100000, 999999), amount: randomBetween(10, 200), method: "paypal" },
    ],
    "email-send": [
      { to: "user@example.com", subject: "Your order has shipped", template: "shipping-update" },
      { to: "user@example.com", subject: "Welcome!", template: "welcome" },
    ],
    "data-aggregation": [
      { source: "events", dateRange: "24h", metrics: ["pageviews", "conversions"] },
      { source: "transactions", dateRange: "1h", metrics: ["revenue", "aov"] },
    ],
  };

  const errorMessages = [
    "Connection timeout after 30000ms",
    "Payment gateway returned HTTP 503",
    "Rate limit exceeded: 429 Too Many Requests",
    "Invalid payload: missing required field 'orderId'",
    "Database deadlock detected, retrying",
    "Email delivery failed: mailbox full",
    "Insufficient funds for transaction",
    "External service unavailable: inventory-api.internal",
  ];

  const logMessages = [
    { level: "info", message: "Job started processing" },
    { level: "info", message: "Validating input parameters" },
    { level: "info", message: "Connecting to external service" },
    { level: "info", message: "Processing completed successfully" },
    { level: "warn", message: "Slow response from downstream service (>5s)" },
    { level: "warn", message: "Retrying connection attempt 2/3" },
    { level: "error", message: "Unhandled exception in job handler" },
    { level: "debug", message: "Payload deserialized, 3 fields extracted" },
  ];

  const queueKeys = Object.keys(queueIds);
  const totalJobs = 200;
  const allJobData: Array<{
    id: string;
    queueId: string;
    queueName: string;
    projectId: string;
    type: JobType;
    status: JobStatus;
    priority: number;
    payload: object;
    attempt: number;
    maxRetries: number;
    lastError: string | null;
    claimedBy: string | null;
    claimedAt: Date | null;
    startedAt: Date | null;
    completedAt: Date | null;
    createdAt: Date;
  }> = [];

  for (let i = 0; i < totalJobs; i++) {
    const queueKey = randomChoice(queueKeys);
    const qDef = queueDefs.find(q => q.key === queueKey)!;
    const picked = pickWeighted(statusDistribution);
    const typePicked = pickWeighted(typeDistribution);
    const queueId = queueIds[queueKey];

    // Spread creation times over last 24h with realistic pattern
    // More jobs during "business hours" (higher density 4-16h ago)
    let hoursOffset: number;
    if (Math.random() < 0.6) {
      hoursOffset = randomBetween(1, 12); // peak hours
    } else {
      hoursOffset = randomBetween(12, 24); // off-peak
    }

    const createdAt = hoursAgo(hoursOffset);
    const attempt = picked.status === JobStatus.DEAD_LETTER ? qDef.maxRetries : randomBetween(0, Math.min(2, qDef.maxRetries));
    const isCompleted = [JobStatus.COMPLETED, JobStatus.FAILED, JobStatus.DEAD_LETTER].includes(picked.status);
    const workerId = randomChoice([workerId1, workerId2]);

    const completedAt = isCompleted ? new Date(createdAt.getTime() + randomBetween(100, 120000)) : null;
    const startedAt = [JobStatus.RUNNING, JobStatus.CLAIMED, JobStatus.COMPLETED, JobStatus.FAILED, JobStatus.DEAD_LETTER].includes(picked.status)
      ? new Date(createdAt.getTime() + randomBetween(100, 5000))
      : null;
    const claimedAt = startedAt;

    const payloads = payloadTemplates[queueKey] || [{ queue: queueKey, index: i }];

    allJobData.push({
      id: `f${String(i).padStart(7, "0")}-0000-4000-8000-${String(i).padStart(12, "0")}`,
      queueId,
      queueName: qDef.name,
      projectId: qDef.projectId,
      type: typePicked.type,
      status: picked.status,
      priority: qDef.priority,
      payload: randomChoice(payloads),
      attempt,
      maxRetries: qDef.maxRetries,
      lastError: [JobStatus.FAILED, JobStatus.DEAD_LETTER].includes(picked.status) ? randomChoice(errorMessages) : null,
      claimedBy: [JobStatus.CLAIMED, JobStatus.RUNNING, JobStatus.COMPLETED, JobStatus.FAILED, JobStatus.DEAD_LETTER].includes(picked.status) ? workerId : null,
      claimedAt,
      startedAt,
      completedAt,
      createdAt,
    });
  }

  // Batch insert jobs in chunks
  const chunkSize = 50;
  for (let i = 0; i < allJobData.length; i += chunkSize) {
    const chunk = allJobData.slice(i, i + chunkSize);
    await prisma.job.createMany({ data: chunk });
  }

  // ── Job Executions (for completed/failed/dead-letter jobs) ─────
  console.log("  Creating job executions...");
  const execData: Array<{
    jobId: string;
    workerId: string;
    attempt: number;
    status: string;
    startedAt: Date;
    completedAt: Date | null;
    durationMs: number | null;
    error: object | null;
    result: object | null;
  }> = [];

  const executedJobs = allJobData.filter(j =>
    [JobStatus.COMPLETED, JobStatus.FAILED, JobStatus.DEAD_LETTER].includes(j.status) && j.startedAt
  );

  for (const job of executedJobs) {
    const durationMs = randomBetween(50, 30000);
    const isFailed = [JobStatus.FAILED, JobStatus.DEAD_LETTER].includes(job.status);
    const workerId = job.claimedBy || workerId1;

    // For jobs with retries, create execution records for each attempt
    const attempts = job.attempt > 0 ? job.attempt : 1;
    for (let a = 1; a <= attempts; a++) {
      const attemptFailed = a < attempts || isFailed;
      const attemptStarted = new Date((job.startedAt?.getTime() || job.createdAt.getTime()) - (attempts - a) * 5000);
      const attemptDuration = randomBetween(100, 15000);
      const attemptCompleted = new Date(attemptStarted.getTime() + attemptDuration);

      execData.push({
        jobId: job.id,
        workerId,
        attempt: a,
        status: attemptFailed ? "failed" : "completed",
        startedAt: attemptStarted,
        completedAt: attemptCompleted,
        durationMs: attemptDuration,
        error: attemptFailed ? { message: job.lastError || "Unknown error", code: "EXECUTION_ERROR" } : null,
        result: attemptFailed ? null : { success: true, processedAt: attemptCompleted.toISOString() },
      });
    }
  }

  if (execData.length > 0) {
    for (let i = 0; i < execData.length; i += chunkSize) {
      const chunk = execData.slice(i, i + chunkSize);
      await prisma.jobExecution.createMany({ data: chunk });
    }
  }

  // ── Retry History ──────────────────────────────────────────────
  console.log("  Creating retry history...");
  const retryData: Array<{
    jobId: string;
    attempt: number;
    error: object;
    backoffDelayMs: number;
    retriedAt: Date;
    reason: string;
  }> = [];

  const retriedJobs = allJobData.filter(j => j.attempt > 0);
  for (const job of retriedJobs) {
    for (let a = 1; a <= job.attempt; a++) {
      const backoff = a * (job.attempt === 1 ? 1000 : job.attempt === 2 ? 2000 : 4000);
      retryData.push({
        jobId: job.id,
        attempt: a,
        error: { message: job.lastError || "Execution failed" },
        backoffDelayMs: backoff,
        retriedAt: new Date(job.createdAt.getTime() + a * backoff + randomBetween(100, 2000)),
        reason: `Retry ${a}/${job.maxRetries} — ${a < job.maxRetries ? "transient error" : "max retries exceeded"}`,
      });
    }
  }

  if (retryData.length > 0) {
    await prisma.retryHistory.createMany({ data: retryData });
  }

  // ── Job Logs ───────────────────────────────────────────────────
  console.log("  Creating job logs...");
  const logData: Array<{ jobId: string; level: string; message: string; timestamp: Date; metadata: object }> = [];

  // Only add logs for a subset to keep it manageable
  const loggedJobs = allJobData.filter(j =>
    [JobStatus.COMPLETED, JobStatus.FAILED, JobStatus.DEAD_LETTER].includes(j.status)
  ).slice(0, 100);

  for (const job of loggedJobs) {
    const numLogs = randomBetween(2, 6);
    const baseTime = job.createdAt.getTime();
    for (let l = 0; l < numLogs; l++) {
      const tpl = randomChoice(logMessages);
      logData.push({
        jobId: job.id,
        level: tpl.level,
        message: tpl.message,
        timestamp: new Date(baseTime + l * randomBetween(50, 3000)),
        metadata: { attempt: job.attempt + 1, queueName: job.queueName },
      });
    }
  }

  if (logData.length > 0) {
    for (let i = 0; i < logData.length; i += chunkSize) {
      const chunk = logData.slice(i, i + chunkSize);
      await prisma.jobLog.createMany({ data: chunk });
    }
  }

  // ── Dead Letter Queue Entries ──────────────────────────────────
  console.log("  Creating DLQ entries...");
  const dlqJobs = allJobData.filter(j => j.status === JobStatus.DEAD_LETTER);
  if (dlqJobs.length > 0) {
    await prisma.deadLetterQueueEntry.createMany({
      data: dlqJobs.map(job => ({
        jobId: job.id,
        queueId: job.queueId,
        projectId: job.projectId,
        payload: job.payload,
        lastError: job.lastError,
        attempts: job.attempt,
        deadAt: job.completedAt || new Date(),
      })),
    });
  }

  // ── Summary ────────────────────────────────────────────────────
  const counts = await Promise.all([
    prisma.user.count(),
    prisma.organization.count(),
    prisma.project.count(),
    prisma.queue.count(),
    prisma.job.count(),
    prisma.jobExecution.count(),
    prisma.retryHistory.count(),
    prisma.jobLog.count(),
    prisma.worker.count(),
    prisma.workerHeartbeat.count(),
    prisma.deadLetterQueueEntry.count(),
  ]);

  console.log("\n  Seed complete:");
  console.log(`    Users:            ${counts[0]}`);
  console.log(`    Organizations:    ${counts[1]}`);
  console.log(`    Projects:         ${counts[2]}`);
  console.log(`    Queues:           ${counts[3]}`);
  console.log(`    Jobs:             ${counts[4]}`);
  console.log(`    Job Executions:   ${counts[5]}`);
  console.log(`    Retry History:    ${counts[6]}`);
  console.log(`    Job Logs:         ${counts[7]}`);
  console.log(`    Workers:          ${counts[8]}`);
  console.log(`    Heartbeats:       ${counts[9]}`);
  console.log(`    DLQ Entries:      ${counts[10]}`);
  console.log(`\n  Login credentials:`);
  console.log(`    Email: admin@system.com      |  Password: password123  (Admin - full system access)`);
  console.log(`    Email: developer@project.com  |  Password: password123  (User - scoped to projects)`);
}

main()
  .catch((e) => {
    console.error("Seed failed:", e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
