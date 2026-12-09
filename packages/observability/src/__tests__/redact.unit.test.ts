import { describe, expect, it } from "vitest";
import { redactSensitiveAttributes, redactString } from "../redact.js";

describe("@shadowroot/observability redaction", () => {
  it("redacts connection strings, bearer tokens, and secret keys from strings", () => {
    const input =
      "Failed connecting postgres://shadowroot_app:topsecret@db.internal:5432/prod with Bearer abc123.def456";
    const output = redactString(input);
    expect(output).not.toContain("topsecret");
    expect(output).not.toContain("abc123");
    expect(output).toContain("postgres://[REDACTED]");
    expect(output).toContain("Bearer [REDACTED]");
  });

  it("recursively scrubs sensitive attribute keys", () => {
    const scrubbed = redactSensitiveAttributes({
      tenantId: "tenant-1",
      database_url: "postgresql://user:pass@host/db",
      nested: {
        authorization: "Bearer xyz",
        evidencePayload: "raw-finding-data",
        safeCount: 4,
      },
    });

    expect(scrubbed.tenantId).toBe("tenant-1");
    expect(scrubbed.database_url).toBe("[REDACTED]");
    expect((scrubbed.nested as Record<string, unknown>).authorization).toBe(
      "[REDACTED]"
    );
    expect((scrubbed.nested as Record<string, unknown>).evidencePayload).toBe(
      "[REDACTED]"
    );
    expect((scrubbed.nested as Record<string, unknown>).safeCount).toBe(4);
  });
});
