import { generateKeyPairSync, verify, type KeyPairKeyObjectResult } from "node:crypto";
import { describe, expect, it } from "vitest";
import { signPersonalAuditExport } from "../index.js";

describe("personal desk audit attestation", () => {
  it("signs the exact export bytes with ML-DSA-65", () => {
    // Node 24 supports ML-DSA; the repository still targets Node 22 type definitions.
    const keygen = generateKeyPairSync as unknown as (algorithm: "ml-dsa-65") => KeyPairKeyObjectResult;
    const { privateKey, publicKey } = keygen("ml-dsa-65");
    const payload = '{"revision":1}';
    const result = signPersonalAuditExport(payload, privateKey.export({ format: "pem", type: "pkcs8" }).toString());
    const signature = Buffer.from(result.signature, "base64");
    expect(result.algorithm).toBe("ML-DSA-65");
    expect(verify(null, Buffer.from(result.payload), publicKey, signature)).toBe(true);
    expect(verify(null, Buffer.from('{"revision":2}'), publicKey, signature)).toBe(false);
  });
});
