import { createHash, createPrivateKey, createPublicKey, sign } from "node:crypto";

export function signPersonalAuditExport(payload: string, privatePem: string) {
  const privateKey = createPrivateKey(privatePem);
  if (String(privateKey.asymmetricKeyType) !== "ml-dsa-65") {
    throw new Error("Personal audit exports require an ML-DSA-65 signing key.");
  }
  const publicKey = createPublicKey(privateKey);
  const publicDer = publicKey.export({ type: "spki", format: "der" });
  return {
    algorithm: "ML-DSA-65",
    keyFingerprint: createHash("sha256").update(publicDer).digest("hex"),
    payload,
    signature: sign(null, Buffer.from(payload, "utf8"), privateKey).toString("base64"),
  };
}
