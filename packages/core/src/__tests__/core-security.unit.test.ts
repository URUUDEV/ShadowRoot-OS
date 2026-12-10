import { describe, expect, it } from "vitest";
import {
  AgentToolPolicyEnforcer,
  ForbiddenError,
  RedisSlidingWindowRateLimiter,
  SlidingWindowRateLimiter,
} from "../index.js";

describe("@shadowroot/core security controls (unit)", () => {
  it("enforces sliding-window rate limits and resets after window elapses", () => {
    const limiter = new SlidingWindowRateLimiter({ maxKeys: 100 });
    const policy = { windowMs: 1000, maxRequests: 2 };

    const r1 = limiter.check("user-1:/api/v1/tasks", policy, 1000);
    const r2 = limiter.check("user-1:/api/v1/tasks", policy, 1200);
    const r3 = limiter.check("user-1:/api/v1/tasks", policy, 1500);

    expect(r1.allowed).toBe(true);
    expect(r2.allowed).toBe(true);
    expect(r3.allowed).toBe(false);
    expect(r3.remaining).toBe(0);

    const r4 = limiter.check("user-1:/api/v1/tasks", policy, 2500);
    expect(r4.allowed).toBe(true);
  });

  it("blocks Sprint 1 tool execution and enforces L1-L4 autonomy policy checks", () => {
    const enforcer = new AgentToolPolicyEnforcer();

    expect(() =>
      enforcer.assertToolExecutionPermitted({
        agentId: "AGT-SEC-001",
        isRuntimeEnabled: false,
        autonomyLevel: "L3",
        toolName: "read_finding",
        toolRisk: "READ_ONLY",
        hasExplicitPermission: true,
        hasHumanApproval: true,
      })
    ).toThrow(ForbiddenError);

    expect(() =>
      enforcer.assertToolExecutionPermitted({
        agentId: "AGT-SEC-001",
        isRuntimeEnabled: true,
        autonomyLevel: "L1",
        toolName: "patch_ticket",
        toolRisk: "LOW_RISK_MUTATION",
        hasExplicitPermission: true,
        hasHumanApproval: true,
      })
    ).toThrow(ForbiddenError);

    expect(() =>
      enforcer.assertToolExecutionPermitted({
        agentId: "AGT-SEC-001",
        isRuntimeEnabled: true,
        autonomyLevel: "L4",
        toolName: "rotate_key",
        toolRisk: "CRITICAL_MUTATION",
        hasExplicitPermission: true,
        hasHumanApproval: false,
      })
    ).toThrow(ForbiddenError);

    expect(() =>
      enforcer.assertToolExecutionPermitted({
        agentId: "AGT-SEC-001",
        isRuntimeEnabled: true,
        autonomyLevel: "L4",
        toolName: "rotate_key",
        toolRisk: "CRITICAL_MUTATION",
        hasExplicitPermission: true,
        hasHumanApproval: true,
      })
    ).not.toThrow();
  });

  it("enforces distributed RedisSlidingWindowRateLimiter and falls back safely on Redis errors", async () => {
    const counts = new Map<string, number>();
    const fakeRedis = {
      async incr(key: string) {
        const next = (counts.get(key) ?? 0) + 1;
        counts.set(key, next);
        return next;
      },
      async pexpire() {
        return 1;
      },
      async pttl() {
        return 900;
      },
    };

    const distributedLimiter = new RedisSlidingWindowRateLimiter({
      getRedis: () => fakeRedis,
      keyPrefix: "test-rl",
    });

    const policy = { windowMs: 1000, maxRequests: 2 };
    const r1 = await distributedLimiter.check("actor-1:/api/v1/clients", policy, 1000);
    const r2 = await distributedLimiter.check("actor-1:/api/v1/clients", policy, 1100);
    const r3 = await distributedLimiter.check("actor-1:/api/v1/clients", policy, 1200);

    expect(r1.allowed).toBe(true);
    expect(r1.remaining).toBe(1);
    expect(r2.allowed).toBe(true);
    expect(r2.remaining).toBe(0);
    expect(r3.allowed).toBe(false);

    // Simulate transient Redis failure -> falls back cleanly to in-memory limiter
    const failingLimiter = new RedisSlidingWindowRateLimiter({
      getRedis: () => ({
        async incr() {
          throw new Error("Redis connection closed");
        },
        async pexpire() {
          return 1;
        },
        async pttl() {
          return 1000;
        },
      }),
    });

    const f1 = await failingLimiter.check("actor-2:/api/v1/projects", policy, 2000);
    const f2 = await failingLimiter.check("actor-2:/api/v1/projects", policy, 2100);
    const f3 = await failingLimiter.check("actor-2:/api/v1/projects", policy, 2200);
    expect(f1.allowed).toBe(true);
    expect(f2.allowed).toBe(true);
    expect(f3.allowed).toBe(false);
  });
});
