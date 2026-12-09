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
