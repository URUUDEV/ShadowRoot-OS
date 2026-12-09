const SENSITIVE_KEY_PATTERN =
  /(password|secret|token|authorization|cookie|api[-_]?key|service[-_]?role|database_url|dsn|evidence|raw_payload|private[-_]?key|jwt)/i;

const SENSITIVE_STRING_PATTERNS: Array<{ regex: RegExp; replacement: string }> = [
  {
    regex: /\bBearer\s+[A-Za-z0-9\-._~+/]+=*/gi,
    replacement: "Bearer [REDACTED]",
  },
  {
    regex: /\b(postgres(?:ql)?|rediss?):\/\/[^\s"'`]+/gi,
    replacement: "$1://[REDACTED]",
  },
  {
    regex: /\bsk-[A-Za-z0-9_-]{12,}/g,
    replacement: "sk-[REDACTED]",
  },
  {
    regex: /\bsb_secret_[A-Za-z0-9_-]+/g,
    replacement: "sb_secret_[REDACTED]",
  },
];

export function redactString(input: string): string {
  let output = input;
  for (const rule of SENSITIVE_STRING_PATTERNS) {
    output = output.replace(rule.regex, rule.replacement);
  }
  return output;
}

export function redactSensitiveValue(value: unknown, keyHint?: string): unknown {
  if (keyHint && SENSITIVE_KEY_PATTERN.test(keyHint)) {
    return "[REDACTED]";
  }
  if (typeof value === "string") {
    return redactString(value);
  }
  if (Array.isArray(value)) {
    return value.map((item) => redactSensitiveValue(item));
  }
  if (value !== null && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = redactSensitiveValue(v, k);
    }
    return out;
  }
  return value;
}

export function redactSensitiveAttributes(
  input: Record<string, unknown>
): Record<string, unknown> {
  return redactSensitiveValue(input) as Record<string, unknown>;
}
