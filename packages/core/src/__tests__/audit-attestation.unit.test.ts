import { generateKeyPairSync, verify } from "node:crypto";
import { describe, expect, it } from "vitest";
import { signPersonalAuditExport } from "../index.js";

describe("personal desk audit attestation", () => {
  it("signs the exact export bytes with ML-DSA-65", () => {
    const { privateKey, publicKey } = generateKeyPairSync("ml-dsa-65");
    const payload = '{"revision":1}';
    const result = signPersonalAuditExport(payload, privateKey.export({ format: "pem", type: "pkcs8" }).toString());
    const signature = Buffer.from(result.signature, "base64");
    expect(result.algorithm).toBe("ML-DSA-65");
    expect(verify(null, Buffer.from(result.payload), publicKey, signature)).toBe(true);
    expect(verify(null, Buffer.from('{"revision":2}'), publicKey, signature)).toBe(false);
  });
});
