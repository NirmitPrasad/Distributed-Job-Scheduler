import { prisma } from "./index.js";

/**
 * Distributed Lock Manager
 *
 * Provides a Postgres-backed implementation for distributed orchestration.
 */
export class DistributedLockManager {
  /**
   * Attempts to acquire a distributed lock.
   * If the lock is already held by someone else but has expired, it will be forcefully acquired.
   *
   * @param key The unique string key for the lock
   * @param ttlMs Time to live in milliseconds
   * @param workerId The identifier for the worker acquiring the lock
   * @returns true if the lock was acquired, false if it is currently held by someone else
   */
  static async acquire(key: string, ttlMs: number = 30000, workerId: string): Promise<boolean> {
    const expiresAt = new Date(Date.now() + ttlMs);

    try {
      // We use Prisma's executeRaw because we need an atomic UPSERT that only overwrites 
      // if the existing lock has expired. Prisma's standard `upsert` doesn't support complex 
      // WHERE conditions on the UPDATE clause cleanly without transaction risks.
      const result = await prisma.$executeRaw`
        INSERT INTO distributed_locks (key, worker_id, acquired_at, expires_at)
        VALUES (${key}, ${workerId}::uuid, NOW(), ${expiresAt})
        ON CONFLICT (key) DO UPDATE 
        SET worker_id = EXCLUDED.worker_id,
            acquired_at = EXCLUDED.acquired_at,
            expires_at = EXCLUDED.expires_at
        WHERE distributed_locks.expires_at < NOW()
      `;

      // If exactly 1 row was affected, we acquired the lock.
      // In Postgres, INSERT ON CONFLICT DO UPDATE returns 1 if inserted, 1 if updated (or sometimes 2). 
      // Actually, $executeRaw returns the number of rows affected.
      // If it's 0, it means it conflicted and the WHERE condition failed (i.e. someone else holds an active lock).
      return result > 0;
    } catch (err) {
      return false;
    }
  }

  /**
   * Extends the TTL of a lock currently held by this worker.
   */
  static async extend(key: string, ttlMs: number, workerId: string): Promise<boolean> {
    const newExpiresAt = new Date(Date.now() + ttlMs);

    try {
      const result = await prisma.$executeRaw`
        UPDATE distributed_locks
        SET expires_at = ${newExpiresAt}
        WHERE key = ${key} AND worker_id = ${workerId}::uuid
      `;
      return result > 0;
    } catch (err) {
      return false;
    }
  }

  /**
   * Releases a lock held by this worker.
   */
  static async release(key: string, workerId: string): Promise<boolean> {
    try {
      const result = await prisma.$executeRaw`
        DELETE FROM distributed_locks
        WHERE key = ${key} AND worker_id = ${workerId}::uuid
      `;
      return result > 0;
    } catch (err) {
      return false;
    }
  }

  /**
   * Cleans up expired locks from the database to prevent the table from growing indefinitely.
   * This should be called periodically by a background worker.
   */
  static async cleanExpiredLocks(): Promise<number> {
    try {
      const result = await prisma.$executeRaw`
        DELETE FROM distributed_locks
        WHERE expires_at < NOW()
      `;
      return result;
    } catch (err) {
      return 0;
    }
  }
}
