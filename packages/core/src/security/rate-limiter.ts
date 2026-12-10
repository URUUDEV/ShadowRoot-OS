export interface RateLimitDecision {
  allowed: boolean;
  limit: number;
  remaining: number;
  resetAtMs: number;
}

export interface RateLimitPolicy {
  windowMs: number;
  maxRequests: number;
}

/**
 * Sliding-window rate limiter with bounded key storage to prevent unbounded memory growth.
 */
export class SlidingWindowRateLimiter {
  private readonly buckets = new Map<string, number[]>();
  private readonly maxKeys: number;

  constructor(options?: { maxKeys?: number }) {
    this.maxKeys = options?.maxKeys ?? 10000;
  }

  check(
    key: string,
    policy: RateLimitPolicy,
    nowMs: number = Date.now()
  ): RateLimitDecision {
    const windowStart = nowMs - policy.windowMs;
    const existing = this.buckets.get(key) ?? [];
    const active = existing.filter((ts) => ts > windowStart);

    if (active.length >= policy.maxRequests) {
      const oldest = active[0] ?? nowMs;
      this.buckets.set(key, active);
      return {
        allowed: false,
        limit: policy.maxRequests,
        remaining: 0,
        resetAtMs: oldest + policy.windowMs,
      };
    }

    if (!this.buckets.has(key) && this.buckets.size >= this.maxKeys) {
      const firstKey = this.buckets.keys().next().value;
      if (firstKey !== undefined) {
        this.buckets.delete(firstKey);
      }
    }

    active.push(nowMs);
    this.buckets.set(key, active);
    const oldest = active[0] ?? nowMs;

    return {
      allowed: true,
      limit: policy.maxRequests,
      remaining: Math.max(0, policy.maxRequests - active.length),
      resetAtMs: oldest + policy.windowMs,
    };
  }
}

export interface RedisRateLimitClient {
  incr(key: string): Promise<number>;
  pexpire(key: string, milliseconds: number): Promise<number>;
  pttl(key: string): Promise<number>;
}

/**
 * Distributed Redis-backed rate limiter with safe automatic fallback to
 * in-memory SlidingWindowRateLimiter when Redis is transiently unreachable.
 */
export class RedisSlidingWindowRateLimiter {
  private readonly fallback: SlidingWindowRateLimiter;
  private readonly keyPrefix: string;
  private readonly getRedis: () => RedisRateLimitClient | null;

  constructor(options: {
    getRedis: () => RedisRateLimitClient | null;
    keyPrefix?: string;
    maxFallbackKeys?: number;
  }) {
    this.getRedis = options.getRedis;
    this.keyPrefix = options.keyPrefix ?? "shadowroot:ratelimit";
    this.fallback = new SlidingWindowRateLimiter({
      maxKeys: options.maxFallbackKeys ?? 5000,
    });
  }

  async check(
    key: string,
    policy: RateLimitPolicy,
    nowMs: number = Date.now()
  ): Promise<RateLimitDecision> {
    const redis = this.getRedis();
    if (!redis) {
      return this.fallback.check(key, policy, nowMs);
    }

    const bucket = Math.floor(nowMs / policy.windowMs);
    const namespacedKey = `${this.keyPrefix}:${key}:${bucket}`;

    try {
      const count = await redis.incr(namespacedKey);
      let ttlMs: number;
      if (count === 1) {
        await redis.pexpire(namespacedKey, policy.windowMs);
        ttlMs = policy.windowMs;
      } else {
        ttlMs = await redis.pttl(namespacedKey);
        if (ttlMs <= 0) {
          await redis.pexpire(namespacedKey, policy.windowMs);
          ttlMs = policy.windowMs;
        }
      }

      const resetAtMs = nowMs + Math.max(1, ttlMs);
      if (count > policy.maxRequests) {
        return {
          allowed: false,
          limit: policy.maxRequests,
          remaining: 0,
          resetAtMs,
        };
      }

      return {
        allowed: true,
        limit: policy.maxRequests,
        remaining: Math.max(0, policy.maxRequests - count),
        resetAtMs,
      };
    } catch {
      return this.fallback.check(key, policy, nowMs);
    }
  }
}
