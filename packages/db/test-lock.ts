import { DistributedLockManager } from "./src/lock.js";

async function run() {
  const key = "test-resource-lock";
  const worker1 = "550e8400-e29b-41d4-a716-446655440001";
  const worker2 = "550e8400-e29b-41d4-a716-446655440002";

  console.log("Worker 1 attempting to acquire lock...");
  const w1Success = await DistributedLockManager.acquire(key, 5000, worker1);
  console.log(`Worker 1 acquired: ${w1Success}`); // Expected: true

  console.log("Worker 2 attempting to acquire same lock...");
  const w2Success = await DistributedLockManager.acquire(key, 5000, worker2);
  console.log(`Worker 2 acquired: ${w2Success}`); // Expected: false

  console.log("Worker 1 extending lock...");
  const extSuccess = await DistributedLockManager.extend(key, 10000, worker1);
  console.log(`Worker 1 extended: ${extSuccess}`); // Expected: true

  console.log("Worker 2 extending lock (should fail)...");
  const extFail = await DistributedLockManager.extend(key, 10000, worker2);
  console.log(`Worker 2 extended: ${extFail}`); // Expected: false

  console.log("Worker 1 releasing lock...");
  const releaseSuccess = await DistributedLockManager.release(key, worker1);
  console.log(`Worker 1 released: ${releaseSuccess}`); // Expected: true

  console.log("Worker 2 attempting to acquire lock again...");
  const w2SuccessRetry = await DistributedLockManager.acquire(key, 5000, worker2);
  console.log(`Worker 2 acquired: ${w2SuccessRetry}`); // Expected: true

  console.log("Cleaning up locks (should delete 0 since lock isn't expired)...");
  const cleaned1 = await DistributedLockManager.cleanExpiredLocks();
  console.log(`Cleaned count: ${cleaned1}`); // Expected: 0

  await DistributedLockManager.release(key, worker2);
  console.log("Done!");
}

run().catch(console.error).finally(() => process.exit(0));
