import dotenv from "dotenv";
import path from "path";
dotenv.config({ path: path.resolve(process.cwd(), "../../.env") });
import os from "os";
import prisma from "@codity/db";
import { config } from "./lib/config.js";
import { logger } from "./lib/logger.js";
import { claimJob } from "./lib/claim.js";
import { executeJob } from "./lib/executor.js";
import { WorkerHeartbeat, detectDeadWorkers } from "./lib/heartbeat.js";
import { setupHealthServer } from "./health.js";
import { DistributedLockManager, initShardingConfig } from "@codity/db";
import pg from "pg";

// ── State ─────────────────────────────────────────────────────
let isShuttingDown = false;
let activeJobs = 0;
const inFlightJobs = new Map<string, Promise<void>>();
const activeJobsPerQueue = new Map<string, number>();

// ── Event-Driven Execution ──────────────────────────────────────
const pgClients: pg.Client[] = [];

async function attemptClaim() {
  if (isShuttingDown || activeJobs >= config.concurrency) return;
  
  const job = await claimJob(config.workerId, activeJobsPerQueue);
  if (job) {
    activeJobs++;
    
    const queueCount = activeJobsPerQueue.get(job.queueId) || 0;
    activeJobsPerQueue.set(job.queueId, queueCount + 1);

    logger.info({ jobId: job.id, activeJobs, queueId: job.queueId, activeInQueue: queueCount + 1 }, "Executing job");

    const jobPromise = executeJob(job)
      .finally(() => {
        inFlightJobs.delete(job.id);
        activeJobs--;

        const currentQueueCount = activeJobsPerQueue.get(job.queueId) || 1;
        if (currentQueueCount <= 1) {
          activeJobsPerQueue.delete(job.queueId);
        } else {
          activeJobsPerQueue.set(job.queueId, currentQueueCount - 1);
        }

        if (!isShuttingDown) setImmediate(attemptClaim);
      })
      .catch((err) => {
        logger.error({ err, jobId: job.id }, "Unexpected error in job execution");
      });

    inFlightJobs.set(job.id, jobPromise);

    if (!isShuttingDown) setImmediate(attemptClaim);
  }
}

async function setupEventListeners() {
  const shard0Url = process.env.SHARD_0_URL || process.env.DATABASE_URL;
  const shard1Url = process.env.SHARD_1_URL || process.env.DATABASE_URL;
  
  const urls = Array.from(new Set([shard0Url, shard1Url])).filter(Boolean) as string[];

  for (const url of urls) {
    const client = new pg.Client({ connectionString: url });
    await client.connect();
    
    client.on("notification", (msg) => {
      if (msg.channel === "new_job") {
        logger.debug("Received new_job event via LISTEN/NOTIFY, attempting claim");
        attemptClaim().catch(err => logger.error({ err }, "Error in event handler"));
      }
    });

    await client.query("LISTEN new_job");
    pgClients.push(client);
    logger.info({ url: url.substring(0, 30) + "..." }, "Listening for postgres events on shard");
  }
}

// ── Main worker loop ──────────────────────────────────────────
async function pollLoop(_heartbeat: WorkerHeartbeat) {
  while (!isShuttingDown) {
    try {
      await attemptClaim();
    } catch (err) {
      logger.error({ err }, "Error in poll loop");
    }

    await sleep(config.pollIntervalMs);
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// ── Graceful shutdown ──────────────────────────────────────────
async function gracefulShutdown(signal: string) {
  if (isShuttingDown) return;
  isShuttingDown = true;

  logger.info({ signal, inFlightCount: inFlightJobs.size }, "Graceful shutdown initiated");

  // Stop accepting new work
  // Wait for in-flight jobs with timeout
  if (inFlightJobs.size > 0) {
    logger.info({ count: inFlightJobs.size }, "Waiting for in-flight jobs to complete");

    const timeout = new Promise<void>((resolve) => {
      setTimeout(() => {
        logger.warn({ count: inFlightJobs.size }, "Shutdown timeout reached, forcing exit");
        resolve();
      }, config.shutdownTimeoutMs);
    });

    await Promise.race([
      Promise.allSettled([...inFlightJobs.values()]).then(() => {
        logger.info("All in-flight jobs completed");
      }),
      timeout,
    ]);
  }

  // Clean up
  for (const client of pgClients) {
    await client.end();
  }
  await prisma.$disconnect();
  logger.info("Database connections closed");
  process.exit(0);
}

// ── Entry point ───────────────────────────────────────────────
async function main() {
  logger.info(
    {
      workerId: config.workerId,
      concurrency: config.concurrency,
      pollIntervalMs: config.pollIntervalMs,
    },
    "Starting worker"
  );

  await initShardingConfig();

  // Start health server
  setupHealthServer();

  // Start heartbeat
  const heartbeat = new WorkerHeartbeat(config.workerId);
  await heartbeat.start(os.hostname(), process.pid, () => activeJobs);

  // Register signal handlers
  process.on("SIGTERM", () => gracefulShutdown("SIGTERM"));
  process.on("SIGINT", () => gracefulShutdown("SIGINT"));

  // Dead worker detection (every 60s)
  setInterval(detectDeadWorkers, 60_000);

  // Expired locks cleanup (every 60s)
  setInterval(() => {
    DistributedLockManager.cleanExpiredLocks().catch(err => {
      logger.error({ err }, "Failed to clean up expired locks");
    });
  }, 60_000);

  // Start event listeners
  await setupEventListeners();

  // Start poll loop (hybrid mode)
  await pollLoop(heartbeat);
}

main().catch((err) => {
  logger.fatal({ err }, "Worker crashed");
  process.exit(1);
});
