import { SecurityConfigurationError, type AppEnv } from "@shadowroot/config";
import type { RedisOptions } from "ioredis";
import IORedis from "ioredis";

export type RedisClientRole = "producer" | "worker";

export function buildRedisConnectionOptions(params: {
  redisUrl: string;
  appEnv: AppEnv;
  role: RedisClientRole;
}): RedisOptions {
  const { redisUrl, appEnv, role } = params;
  const parsed = new URL(redisUrl);

  if (
    (appEnv === "staging" || appEnv === "production") &&
    parsed.protocol !== "rediss:"
  ) {
    throw new SecurityConfigurationError(
      `Redis TLS (rediss://) is mandatory in ${appEnv}.`
    );
  }

  const dbIndex =
    parsed.pathname && parsed.pathname !== "/"
      ? Number.parseInt(parsed.pathname.slice(1), 10)
      : 0;

  return {
    host: parsed.hostname,
    port: parsed.port ? Number.parseInt(parsed.port, 10) : 6379,
    username: parsed.username ? decodeURIComponent(parsed.username) : undefined,
    password: parsed.password ? decodeURIComponent(parsed.password) : undefined,
    db: Number.isNaN(dbIndex) ? 0 : dbIndex,
    tls:
      parsed.protocol === "rediss:"
        ? { rejectUnauthorized: true }
        : undefined,
    connectTimeout: 10000,
    enableReadyCheck: true,
    // BullMQ workers require maxRetriesPerRequest: null; web producers fail fast.
    maxRetriesPerRequest: role === "worker" ? null : 3,
    enableOfflineQueue: role === "worker",
    lazyConnect: true,
  };
}

export function getBullMqPrefix(appEnv: AppEnv): string {
  return `sr:${appEnv}`;
}

const KEY_SEGMENT_PATTERN = /^[a-zA-Z0-9._-]+$/;

function assertKeySegment(segment: string, label: string): string {
  if (!KEY_SEGMENT_PATTERN.test(segment)) {
    throw new SecurityConfigurationError(
      `Invalid Redis key ${label}: must match /^[a-zA-Z0-9._-]+$/`
    );
  }
  return segment;
}

/**
 * Builds a namespaced Redis key (`sr:<env>:<entity>:<id>`) using `:` separators.
 */
export function buildRedisKey(
  appEnv: AppEnv,
  entity: string,
  id: string
): string {
  return `${getBullMqPrefix(appEnv)}:${assertKeySegment(entity, "entity")}:${assertKeySegment(id, "id")}`;
}

export interface RedisCacheWriter {
  set(
    key: string,
    value: string,
    expiryMode: "EX",
    seconds: number
  ): Promise<unknown>;
}

/**
 * Writes a cache entry with a mandatory positive integer TTL (never unbounded).
 */
export async function setBoundedCacheValue(
  client: RedisCacheWriter,
  key: string,
  value: string,
  ttlSeconds: number
): Promise<void> {
  if (!Number.isInteger(ttlSeconds) || ttlSeconds <= 0) {
    throw new SecurityConfigurationError(
      "Redis cache TTL must be a positive integer number of seconds."
    );
  }
  await client.set(key, value, "EX", ttlSeconds);
}

export interface RedisKeyScanner {
  scan(
    cursor: string,
    matchOption: "MATCH",
    pattern: string,
    countOption: "COUNT",
    count: number
  ): Promise<[string, string[]]>;
}

/**
 * Iterates matching Redis keys using cursor-based SCAN (never KEYS).
 */
export async function scanRedisKeys(
  client: RedisKeyScanner,
  pattern: string,
  count = 100
): Promise<string[]> {
  if (!pattern.trim()) {
    throw new SecurityConfigurationError("Redis SCAN pattern must be non-empty.");
  }
  const batchSize = Number.isInteger(count) && count > 0 ? count : 100;
  const collected: string[] = [];
  let cursor = "0";
  do {
    const [nextCursor, batch] = await client.scan(
      cursor,
      "MATCH",
      pattern,
      "COUNT",
      batchSize
    );
    cursor = nextCursor;
    collected.push(...batch);
  } while (cursor !== "0");
  return collected;
}

export function createRedisClient(params: {
  redisUrl: string;
  appEnv: AppEnv;
  role: RedisClientRole;
}): IORedis {
  const options = buildRedisConnectionOptions(params);
  return new IORedis(options);
}
