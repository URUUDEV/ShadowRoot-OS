import type { ChatMessage, DataClassification } from "./types.js";

const CLASSIFICATION_RANK: Record<DataClassification, number> = {
  PUBLIC: 1,
  INTERNAL: 2,
  CONFIDENTIAL: 3,
  CLIENT_SECURITY_EVIDENCE: 4,
  RESTRICTED_PII: 5,
};

const SECURITY_EVIDENCE_INDICATORS: RegExp[] = [
  /tenants\/[a-zA-Z0-9_-]+\/evidence\//i,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
  /\bsb_secret_[A-Za-z0-9_-]+/,
  /\bCVE-\d{4}-\d{4,7}\b/i,
  /\b(vulnerability[_ ]evidence|exploit[_ ]payload|iam[_ ]policy[_ ]dump|security[_ ]finding)\b/i,
];

const PII_INDICATORS: RegExp[] = [
  /\b\d{3}-\d{2}-\d{4}\b/, // SSN-like pattern
];

function maxClassification(
  a: DataClassification,
  b: DataClassification
): DataClassification {
  return CLASSIFICATION_RANK[a] >= CLASSIFICATION_RANK[b] ? a : b;
}

/**
 * Inspects request messages before provider routing and upgrades classification
 * monotonically whenever security evidence or restricted indicators appear.
 * Classification can never be downgraded below declaredClassification.
 */
export function classifyModelPayload(params: {
  declaredClassification: DataClassification;
  messages: ChatMessage[];
}): DataClassification {
  let effective = params.declaredClassification;
  const combined = params.messages.map((m) => m.content).join("\n");

  for (const regex of PII_INDICATORS) {
    if (regex.test(combined)) {
      effective = maxClassification(effective, "RESTRICTED_PII");
    }
  }

  for (const regex of SECURITY_EVIDENCE_INDICATORS) {
    if (regex.test(combined)) {
      effective = maxClassification(effective, "CLIENT_SECURITY_EVIDENCE");
    }
  }

  return effective;
}
