import { z } from "zod";

export const AppEnvSchema = z.enum(["development", "staging", "production"]);
export type AppEnv = z.infer<typeof AppEnvSchema>;

export class SecurityConfigurationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SecurityConfigurationError";
  }
}

export const PublicEnvSchema = z.object({
  NEXT_PUBLIC_APP_ENV: AppEnvSchema.default("development"),
  NEXT_PUBLIC_APP_URL: z.string().url(),
  NEXT_PUBLIC_SUPABASE_URL: z.string().url(),
  NEXT_PUBLIC_SUPABASE_ANON_KEY: z.string().min(20),
});

export type PublicEnv = z.infer<typeof PublicEnvSchema>;

const FORBIDDEN_PUBLIC_VALUE_PATTERNS: Array<{ label: string; regex: RegExp }> = [
  { label: "Supabase secret key", regex: /\bsb_secret_/i },
  { label: "PostgreSQL DSN", regex: /\bpostgres(ql)?:\/\//i },
  { label: "Redis DSN", regex: /\brediss?:\/\//i },
  { label: "Secret API token", regex: /\bsk-[a-zA-Z0-9_-]{16,}/ },
  { label: "Private key material", regex: /-----BEGIN [A-Z ]*PRIVATE KEY-----/ },
];

function isServiceRoleJwt(value: string): boolean {
  const parts = value.split(".");
  if (parts.length !== 3 || !parts[1]) {
    return false;
  }
  try {
    const normalized = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const decoded = Buffer.from(normalized, "base64").toString("utf8");
    const parsed = JSON.parse(decoded) as { role?: unknown };
    return parsed.role === "service_role";
  } catch {
    return false;
  }
}

/**
 * Ensures no NEXT_PUBLIC_* variable contains server-only credentials or service-role keys.
 */
export function assertNoSecretsInPublicEnv(
  env: Record<string, string | undefined>
): void {
  for (const [key, value] of Object.entries(env)) {
    if (!key.startsWith("NEXT_PUBLIC_") || !value) {
      continue;
    }
    if (
      key.toUpperCase().includes("SERVICE_ROLE") ||
      key.toUpperCase().includes("SECRET") ||
      key.toUpperCase().includes("DATABASE_URL") ||
      key.toUpperCase().includes("REDIS_URL")
    ) {
      throw new SecurityConfigurationError(
        `Forbidden public env variable name detected: ${key}`
      );
    }
    if (isServiceRoleJwt(value)) {
      throw new SecurityConfigurationError(
        `Service-role JWT detected inside public variable ${key}`
      );
    }
    for (const pattern of FORBIDDEN_PUBLIC_VALUE_PATTERNS) {
      if (pattern.regex.test(value)) {
        throw new SecurityConfigurationError(
          `Sensitive credential (${pattern.label}) detected inside public variable ${key}`
        );
      }
    }
  }
}

export function loadPublicEnv(
  env: Record<string, string | undefined> = process.env
): PublicEnv {
  assertNoSecretsInPublicEnv(env);
  const parsed = PublicEnvSchema.safeParse({
    NEXT_PUBLIC_APP_ENV: env.NEXT_PUBLIC_APP_ENV,
    NEXT_PUBLIC_APP_URL: env.NEXT_PUBLIC_APP_URL,
    NEXT_PUBLIC_SUPABASE_URL: env.NEXT_PUBLIC_SUPABASE_URL,
    NEXT_PUBLIC_SUPABASE_ANON_KEY: env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
  });
  if (!parsed.success) {
    throw new SecurityConfigurationError(
      `Invalid public environment configuration: ${parsed.error.issues
        .map((i) => `${i.path.join(".")}: ${i.message}`)
        .join("; ")}`
    );
  }
  return parsed.data;
}
