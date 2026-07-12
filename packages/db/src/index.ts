import { PrismaClient } from "@prisma/client";

export { PrismaClient } from "@prisma/client";
export type * from "@prisma/client";
export * from "./lock.js";

const globalForPrisma = globalThis as unknown as { prisma: PrismaClient };

export const prisma = globalForPrisma.prisma || new PrismaClient({ log: ["warn", "error"] });

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.prisma = prisma;
}

const shard0Url = process.env.SHARD_0_URL || process.env.DATABASE_URL;
const shard1Url = process.env.SHARD_1_URL || process.env.DATABASE_URL;

const shard0 = new PrismaClient({
  datasources: { db: { url: shard0Url } },
  log: ["warn", "error"],
});

const shard1 = new PrismaClient({
  datasources: { db: { url: shard1Url } },
  log: ["warn", "error"],
});

export const shards = [shard0, shard1];

let _shardingEnabled = false;

export function isShardingEnabled(): boolean {
  return _shardingEnabled;
}

export function setShardingEnabled(enabled: boolean) {
  _shardingEnabled = enabled;
}

export async function initShardingConfig() {
  const sync = async () => {
    try {
      const setting = await prisma.systemSetting.findUnique({
        where: { key: "queue_sharding" }
      });
      if (setting) {
        _shardingEnabled = setting.value === true || setting.value === "true";
      }
    } catch (err) {
      console.error("Failed to fetch sharding config", err);
    }
  };
  
  await sync();
  setInterval(sync, 10000);
}

export function getShard(queueId?: string): PrismaClient {
  if (!queueId || !_shardingEnabled) return shards[0];
  let hash = 0;
  for (let i = 0; i < queueId.length; i++) {
    hash = queueId.charCodeAt(i) + ((hash << 5) - hash);
  }
  const index = Math.abs(hash) % shards.length;
  return shards[index];
}

export default prisma;
