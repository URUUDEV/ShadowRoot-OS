import "server-only";
import { loadWebServerEnv, type WebServerEnv } from "@shadowroot/config";
import { createAppDbClient, type ManagedDbHandle } from "@shadowroot/db";
import {
  createAgentOrchestrationQueue,
  createRedisClient,
} from "@shadowroot/queue";
import { S3PrivateObjectStorage } from "@shadowroot/storage";
import type { Queue } from "bullmq";
import type IORedis from "ioredis";
import type { AgentTaskJobPayload } from "@shadowroot/queue";

interface ServerServicesContainer {
  env: WebServerEnv;
  dbHandle: ManagedDbHandle;
  redis: IORedis;
  agentQueue: Queue<AgentTaskJobPayload>;
  storage: S3PrivateObjectStorage;
}

let cachedServices: ServerServicesContainer | null = null;
let databaseServices: { env: WebServerEnv; dbHandle: ManagedDbHandle } | null = null;
let storageClient: S3PrivateObjectStorage | null = null;
let redisClient: IORedis | null = null;
let redisInitAttempted = false;

export function getServerDatabase() {
  if (!databaseServices) {
    const env = loadWebServerEnv();
    databaseServices = { env, dbHandle: createAppDbClient(env.DATABASE_URL, env.APP_ENV) };
  }
  return databaseServices;
}

export function getServerStorage(): S3PrivateObjectStorage | undefined {
  if (cachedServices) {
    return cachedServices.storage;
  }
  if (storageClient) {
    return storageClient;
  }
  try {
    const { env } = getServerDatabase();
    storageClient = new S3PrivateObjectStorage({
      appEnv: env.APP_ENV,
      endpoint: env.STORAGE_ENDPOINT,
      region: env.STORAGE_REGION,
      bucket: env.STORAGE_BUCKET,
      accessKeyId: env.STORAGE_ACCESS_KEY_ID,
      secretAccessKey: env.STORAGE_SECRET_ACCESS_KEY,
      forcePathStyle: env.STORAGE_FORCE_PATH_STYLE,
      defaultPresignTtlSeconds: env.STORAGE_PRESIGN_TTL_SECONDS,
      kmsKeyId: env.STORAGE_KMS_KEY_ID,
    });
    return storageClient;
  } catch {
    return undefined;
  }
}

export function getServerRedis(): IORedis | null {
  if (cachedServices) {
    return cachedServices.redis;
  }
  if (redisInitAttempted) {
    return redisClient;
  }
  redisInitAttempted = true;
  try {
    const { env } = getServerDatabase();
    redisClient = createRedisClient({
      redisUrl: env.REDIS_URL,
      appEnv: env.APP_ENV,
      role: "producer",
    });
    return redisClient;
  } catch {
    return null;
  }
}

export function getServerServices(): ServerServicesContainer {
  if (cachedServices) {
    return cachedServices;
  }

  const { env, dbHandle } = getServerDatabase();
  const redis =
    redisClient ??
    createRedisClient({
      redisUrl: env.REDIS_URL,
      appEnv: env.APP_ENV,
      role: "producer",
    });
  redisClient = redis;
  redisInitAttempted = true;
  const agentQueue = createAgentOrchestrationQueue({
    connection: redis,
    appEnv: env.APP_ENV,
  });
  const storage = new S3PrivateObjectStorage({
    appEnv: env.APP_ENV,
    endpoint: env.STORAGE_ENDPOINT,
    region: env.STORAGE_REGION,
    bucket: env.STORAGE_BUCKET,
    accessKeyId: env.STORAGE_ACCESS_KEY_ID,
    secretAccessKey: env.STORAGE_SECRET_ACCESS_KEY,
    forcePathStyle: env.STORAGE_FORCE_PATH_STYLE,
    defaultPresignTtlSeconds: env.STORAGE_PRESIGN_TTL_SECONDS,
    kmsKeyId: env.STORAGE_KMS_KEY_ID,
  });

  cachedServices = { env, dbHandle, redis, agentQueue, storage };
  return cachedServices;
}
