import { describe, expect, it } from "vitest";
import { SecurityConfigurationError } from "@shadowroot/config";
import {
  buildRedisConnectionOptions,
  buildRedisKey,
  parseAgentTaskJob,
  scanRedisKeys,
  setBoundedCacheValue,
} from "../index.js";

describe("@shadowroot/queue security & configuration", () => {
  it("enforces rediss:// TLS in staging and production", () => {
    expect(() =>
      buildRedisConnectionOptions({
        redisUrl: "redis://:pass@redis.prod.internal:6379/0",
        appEnv: "production",
        role: "worker",
      })
    ).toThrow(SecurityConfigurationError);

    const tlsOpts = buildRedisConnectionOptions({
      redisUrl: "rediss://default:pass@redis.prod.internal:6379/0",
      appEnv: "production",
      role: "worker",
    });
    expect(tlsOpts.tls).toEqual({ rejectUnauthorized: true });
    expect(tlsOpts.maxRetriesPerRequest).toBeNull();
  });

  it("rejects inline credentials inside BullMQ job payloads", () => {
    expect(() =>
      parseAgentTaskJob({
        tenantId: "11111111-1111-4111-8111-111111111111",
        correlationId: "22222222-2222-4222-8222-222222222222",
        workflowId: "wf-1",
        requestedAction: "SUMMARIZE_EVIDENCE_METADATA",
        dataClassification: "CLIENT_SECURITY_EVIDENCE",
        inputRef: "postgresql://shadowroot_app:secret@db/prod",
        initiatedByUserId: "33333333-3333-4333-8333-333333333333",
      })
    ).toThrow();
  });

  it("enforces namespaced keys, bounded cache TTLs, and SCAN iteration", async () => {
    expect(buildRedisKey("development", "agent", "atlas-1")).toBe(
      "sr:development:agent:atlas-1"
    );
    expect(() => buildRedisKey("development", "bad:entity", "1")).toThrow(
      SecurityConfigurationError
    );

    const setCalls: Array<[string, string, string, number]> = [];
    await setBoundedCacheValue(
      {
        async set(key, value, mode, seconds) {
          setCalls.push([key, value, mode, seconds]);
          return "OK";
        },
      },
      "sr:development:session:123",
      "ok",
      60
    );
    expect(setCalls).toEqual([["sr:development:session:123", "ok", "EX", 60]]);

    await expect(
      setBoundedCacheValue(
        { async set() { return "OK"; } },
        "sr:development:session:123",
        "ok",
        0
      )
    ).rejects.toThrow(SecurityConfigurationError);

    const cursors: string[] = [];
    const scanned = await scanRedisKeys(
      {
        async scan(cursor) {
          cursors.push(cursor);
          if (cursor === "0") {
            return ["42", ["sr:development:agent:1"]];
          }
          return ["0", ["sr:development:agent:2"]];
        },
      },
      "sr:development:agent:*"
    );
    expect(cursors).toEqual(["0", "42"]);
    expect(scanned).toEqual([
      "sr:development:agent:1",
      "sr:development:agent:2",
    ]);
  });
});
