/**
 * Concurrency Test — Atomic Job Claiming
 *
 * This test verifies that multiple concurrent claim attempts
 * against the same queue result in zero duplicate executions.
 *
 * It uses a real PostgreSQL database, so it requires a running
 * Postgres instance (via docker-compose or local).
 *
 * Run: npx vitest run tests/concurrency.test.ts
 *
 * This is the single most important correctness test in the system.
 */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { v4 as uuidv4 } from "uuid";
import prisma from "@codity/db";

const TEST_QUEUE_NAME = "concurrency-test-queue";
const NUM_WORKERS = 5;
const NUM_JOBS = 20;

const WORKER_IDS = Array.from({ length: NUM_WORKERS }, () => uuidv4());

let queueId: string;
let projectId: string;
let organizationId: string;

async function setupTestData() {
  // Create org
  const org = await prisma.organization.create({
    data: { name: "Test Org", slug: `test-org-${Date.now()}` },
  });
  organizationId = org.id;

  // Create project
  const project = await prisma.project.create({
    data: { organizationId, name: "Test Project", slug: `test-project-${Date.now()}` },
  });
  projectId = project.id;

  // Create queue
  const queue = await prisma.queue.create({
    data: {
      projectId,
      name: TEST_QUEUE_NAME,
      concurrencyLimit: 10,
      maxRetries: 0,
    },
  });
  queueId = queue.id;

  // Create jobs
  await prisma.$transaction(
    Array.from({ length: NUM_JOBS }, (_, i) =>
      prisma.job.create({
        data: {
          queueId,
          queueName: TEST_QUEUE_NAME,
          projectId,
          type: "IMMEDIATE",
          status: "QUEUED",
          priority: 0,
          payload: { index: i },
        },
      })
    )
  );

  // Create worker records
  await prisma.$transaction(
    Array.from({ length: NUM_WORKERS }, (_, i) =>
      prisma.worker.create({
        data: {
          id: WORKER_IDS[i],
          hostname: "test-host",
          pid: 1000 + i,
        },
      })
    )
  );
}

async function cleanupTestData() {
  const workerIds = WORKER_IDS;
  await prisma.workerHeartbeat.deleteMany({ where: { workerId: { in: workerIds } } });
  
  const jobs = await prisma.job.findMany({ where: { queueId }, select: { id: true } });
  const jobIds = jobs.map(j => j.id);
  await prisma.jobLog.deleteMany({ where: { jobId: { in: jobIds } } });
  await prisma.jobExecution.deleteMany({ where: { jobId: { in: jobIds } } });
  
  await prisma.job.deleteMany({ where: { queueId } });
  await prisma.queue.deleteMany({ where: { id: queueId } });
  await prisma.project.deleteMany({ where: { id: projectId } });
  await prisma.worker.deleteMany({ where: { id: { in: workerIds } } });
  await prisma.organization.deleteMany({ where: { id: organizationId } });
}

/**
 * Simulates claiming a job atomically using FOR UPDATE SKIP LOCKED.
 * Returns the claimed job or null.
 */
async function claimJob(workerId: string) {
  return prisma.$transaction(async (tx) => {
    const jobs = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT j.id
      FROM jobs j
      WHERE j.status = 'QUEUED'
      ORDER BY j.priority DESC, j.created_at ASC
      LIMIT 1
      FOR UPDATE OF j SKIP LOCKED
    `;

    if (jobs.length === 0) return null;

    const jobId = jobs[0].id;

    await tx.job.update({
      where: { id: jobId },
      data: { status: "CLAIMED", claimedBy: workerId, claimedAt: new Date() },
    });

    return tx.job.findUnique({ where: { id: jobId } });
  });
}

/**
 * Simulates executing a job (just marks it as completed).
 */
async function executeJob(jobId: string, workerId: string) {
  await prisma.job.update({
    where: { id: jobId },
    data: { status: "COMPLETED", completedAt: new Date(), claimedBy: workerId },
  });
}

describe("Atomic Job Claiming — Concurrency Test", () => {
  beforeAll(async () => {
    // Cleanup any orphaned test data from previous crashes
    await prisma.jobLog.deleteMany({ where: { job: { queueName: TEST_QUEUE_NAME } } });
    await prisma.jobExecution.deleteMany({ where: { job: { queueName: TEST_QUEUE_NAME } } });
    await prisma.job.deleteMany({ where: { queueName: TEST_QUEUE_NAME } });
    await prisma.queue.deleteMany({ where: { name: TEST_QUEUE_NAME } });
    
    await setupTestData();
  }, 30000);

  afterAll(async () => {
    await cleanupTestData();
  }, 30000);

  it(`zero duplicate executions across ${NUM_WORKERS} concurrent workers claiming ${NUM_JOBS} jobs`, async () => {
    const claimedJobs = new Map<string, string>(); // jobId -> workerId
    const errors: string[] = [];

    // Simulate concurrent workers
    const workerPromises = Array.from({ length: NUM_WORKERS }, async (_, workerIndex) => {
      const workerId = WORKER_IDS[workerIndex];
      const claimedByWorker: string[] = [];

      // Each worker tries to claim and execute up to 10 jobs
      for (let attempt = 0; attempt < 10; attempt++) {
        try {
          const job = await claimJob(workerId);
          if (!job) break;

          // Simulate some processing time
          await new Promise((r) => setTimeout(r, Math.random() * 10));

          await executeJob(job.id, workerId);
          claimedByWorker.push(job.id);
        } catch (err) {
          errors.push(`Worker ${workerIndex}: ${err}`);
        }
      }

      return { workerId, claimed: claimedByWorker };
    });

    const results = await Promise.all(workerPromises);

    // Aggregate all claimed jobs
    for (const result of results) {
      for (const jobId of result.claimed) {
        if (claimedJobs.has(jobId)) {
          errors.push(
            `DUPLICATE: Job ${jobId} claimed by both ${claimedJobs.get(jobId)} and ${result.workerId}`
          );
        }
        claimedJobs.set(jobId, result.workerId);
      }
    }

    // Assert no duplicates
    expect(errors).toEqual([]);

    // Assert all jobs were claimed exactly once
    expect(claimedJobs.size).toBe(NUM_JOBS);

    // Verify in DB: all jobs should be COMPLETED
    const completedJobs = await prisma.job.count({
      where: { queueId, status: "COMPLETED" },
    });
    expect(completedJobs).toBe(NUM_JOBS);

    // Verify no jobs remain QUEUED or CLAIMED
    const remainingJobs = await prisma.job.count({
      where: { queueId, status: { in: ["QUEUED", "CLAIMED"] } },
    });
    expect(remainingJobs).toBe(0);
  }, 60000);
});
