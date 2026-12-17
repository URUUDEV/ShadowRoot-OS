import { z } from "zod";
import {
  AppEnvSchema,
  SecurityConfigurationError,
  assertNoSecretsInPublicEnv,
  type AppEnv,
} from "./public.js";

const PostgresUrlSchema = z
  .string()
  .url()
  .refine(
    (v) => v.startsWith("postgres://") || v.startsWith("postgresql://"),
    "Must be a postgres:// or postgresql:// connection URL"
  );

const RedisUrlSchema = z
  .string()
  .url()
  .refine(
    (v) => v.startsWith("redis://") || v.startsWith("rediss://"),
    "Must be a redis:// or rediss:// connection URL"
  );

const StorageBaseSchema = z.object({
  STORAGE_ENDPOINT: z.string().url(),
  STORAGE_REGION: z.string().min(2),
  STORAGE_BUCKET: z.string().min(3),
  STORAGE_ACCESS_KEY_ID: z.string().min(3),
  STORAGE_SECRET_ACCESS_KEY: z.string().min(8),
  STORAGE_FORCE_PATH_STYLE: z
    .enum(["true", "false"])
    .default("false")
    .transform((v) => v === "true"),
  STORAGE_PRESIGN_TTL_SECONDS: z.coerce.number().int().min(30).max(900).default(300),
  STORAGE_KMS_KEY_ID: z.string().optional(),
});

const OtelBaseSchema = z.object({
  OTEL_SERVICE_NAME: z.string().min(2).default("shadowroot-os"),
  OTEL_EXPORTER_OTLP_ENDPOINT: z.preprocess(
    (value) => typeof value === "string" && value.trim() === "" ? undefined : value,
    z.string().url().optional(),
  ),
  OTEL_EXPORTER_OTLP_HEADERS: z.string().optional(),
  OTEL_LOG_LEVEL: z.enum(["debug", "info", "warn", "error"]).default("info"),
});

export const WebServerEnvSchema = z
  .object({
    APP_ENV: AppEnvSchema,
    VERCEL_ENV: z.string().optional(),
    DATABASE_URL: PostgresUrlSchema,
    SUPABASE_URL: z.string().url(),
    SUPABASE_ANON_KEY: z.string().min(20),
    SUPABASE_JWKS_URL: z.string().url().optional(),
    SUPABASE_JWT_SECRET: z.string().min(16).optional(),
    REDIS_URL: RedisUrlSchema,
    WEBSITE_INTAKE_SECRET: z
      .string()
      .optional()
      .transform((v) => (v && v.trim().length > 0 ? v.trim() : undefined))
      .refine((v) => !v || v.length >= 32, {
        message: "WEBSITE_INTAKE_SECRET must be at least 32 characters when set",
      }),
    WEBSITE_INTAKE_TENANT_ID: z
      .string()
      .optional()
      .transform((v) => (v && v.trim().length > 0 ? v.trim() : undefined))
      .refine(
        (v) =>
          !v ||
          /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
            v
          ),
        { message: "WEBSITE_INTAKE_TENANT_ID must be a valid UUID when set" }
      ),
  })
  .merge(StorageBaseSchema)
  .merge(OtelBaseSchema);

const WorkerStorageOptionalSchema = z.object({
  STORAGE_ENDPOINT: z.string().url().optional(),
  STORAGE_REGION: z.string().min(2).optional(),
  STORAGE_BUCKET: z.string().min(3).optional(),
  STORAGE_ACCESS_KEY_ID: z.string().min(3).optional(),
  STORAGE_SECRET_ACCESS_KEY: z.string().min(8).optional(),
  STORAGE_FORCE_PATH_STYLE: z
    .enum(["true", "false"])
    .default("false")
    .transform((v) => v === "true"),
  STORAGE_PRESIGN_TTL_SECONDS: z.coerce.number().int().min(30).max(900).default(300),
  STORAGE_KMS_KEY_ID: z.string().optional(),
});

export const WorkerEnvSchema = z
  .object({
    APP_ENV: AppEnvSchema,
    VERCEL_ENV: z.string().optional(),
    WORKER_DATABASE_URL: PostgresUrlSchema,
    DATABASE_URL: PostgresUrlSchema.optional(),
    REDIS_URL: RedisUrlSchema,
    AI_ALLOW_EXTERNAL_SECURITY_DATA: z
      .enum(["true", "false"])
      .default("false")
      .transform((v) => v === "true"),
    AI_GATEWAY_MODE: z.enum(["mock", "gateway"]).default("mock"),
    AI_LOCAL_ENDPOINT: z.string().url().optional(),
    AI_OPENAI_API_KEY: z.string().optional(),
    AI_ANTHROPIC_API_KEY: z.string().optional(),
    WORKER_CONCURRENCY: z.coerce.number().int().min(1).max(64).default(4),
    WORKER_HEALTH_HOST: z.string().default("127.0.0.1"),
    WORKER_HEALTH_PORT: z.coerce.number().int().min(1024).max(65535).default(8081),
  })
  .merge(WorkerStorageOptionalSchema)
  .merge(OtelBaseSchema);

export const MigratorEnvSchema = z.object({
  APP_ENV: AppEnvSchema,
  VERCEL_ENV: z.string().optional(),
  DATABASE_DIRECT_URL: PostgresUrlSchema,
});

export type WebServerEnv = z.infer<typeof WebServerEnvSchema>;
export type WorkerEnv = z.infer<typeof WorkerEnvSchema>;
export type MigratorEnv = z.infer<typeof MigratorEnvSchema>;

function extractDbRoleName(dsn: string): string {
  const parsed = new URL(dsn);
  const rawUser = decodeURIComponent(parsed.username);
  // Normalize Supabase Supavisor pooler usernames ("<role>.<project_ref>") to "<role>"
  return rawUser.split(".")[0] ?? rawUser;
}

function hasProdMarker(value: string): boolean {
  const lower = value.toLowerCase();
  return (
    lower.includes(".prod.") ||
    lower.includes("prod-project") ||
    lower.includes("shadowroot_prod") ||
    lower.includes("shadowroot-prod") ||
    lower.includes("-prod-") ||
    lower.includes("production")
  );
}

export function assertTlsAndIsolation(params: {
  appEnv: AppEnv;
  vercelEnv?: string;
  postgresUrls: string[];
  redisUrl?: string;
  httpsUrls: Array<{ name: string; url: string }>;
  allUrlsToCheckForProdLeak: Array<{ name: string; url: string }>;
}): void {
  const { appEnv, vercelEnv, postgresUrls, redisUrl, httpsUrls, allUrlsToCheckForProdLeak } =
    params;

  if (appEnv !== "production" || vercelEnv === "preview") {
    for (const item of allUrlsToCheckForProdLeak) {
      if (hasProdMarker(item.url)) {
        throw new SecurityConfigurationError(
          `Cross-environment isolation violation: ${item.name} references a production resource while APP_ENV=${appEnv}${vercelEnv ? ` VERCEL_ENV=${vercelEnv}` : ""}.`
        );
      }
    }
  }

  if (appEnv === "staging" || appEnv === "production") {
    for (const pgUrl of postgresUrls) {
      const parsed = new URL(pgUrl);
      const sslMode = parsed.searchParams.get("sslmode");
      if (sslMode !== "require" && sslMode !== "verify-full") {
        throw new SecurityConfigurationError(
          `TLS required for PostgreSQL in ${appEnv}: sslmode must be "require" or "verify-full" (got "${sslMode ?? "unset"}").`
        );
      }
    }

    if (redisUrl && !redisUrl.startsWith("rediss://")) {
      throw new SecurityConfigurationError(
        `TLS required for Redis in ${appEnv}: REDIS_URL must use rediss:// scheme.`
      );
    }

    for (const endpoint of httpsUrls) {
      if (!endpoint.url.startsWith("https://")) {
        throw new SecurityConfigurationError(
          `TLS required for ${endpoint.name} in ${appEnv}: URL must use https://.`
        );
      }
    }
  }
}

export function loadWebServerEnv(
  env: Record<string, string | undefined> = process.env
): WebServerEnv {
  assertNoSecretsInPublicEnv(env);
  const parsed = WebServerEnvSchema.safeParse(env);
  if (!parsed.success) {
    throw new SecurityConfigurationError(
      `Invalid web server configuration: ${parsed.error.issues
        .map((i) => `${i.path.join(".")}: ${i.message}`)
        .join("; ")}`
    );
  }
  const data = parsed.data;
  if (!data.SUPABASE_JWKS_URL && !data.SUPABASE_JWT_SECRET) {
    throw new SecurityConfigurationError(
      "Either SUPABASE_JWKS_URL or SUPABASE_JWT_SECRET must be configured."
    );
  }

  assertTlsAndIsolation({
    appEnv: data.APP_ENV,
    vercelEnv: data.VERCEL_ENV,
    postgresUrls: [data.DATABASE_URL],
    redisUrl: data.REDIS_URL,
    httpsUrls: [
      { name: "SUPABASE_URL", url: data.SUPABASE_URL },
      { name: "STORAGE_ENDPOINT", url: data.STORAGE_ENDPOINT },
      ...(data.OTEL_EXPORTER_OTLP_ENDPOINT
        ? [{ name: "OTEL_EXPORTER_OTLP_ENDPOINT", url: data.OTEL_EXPORTER_OTLP_ENDPOINT }]
        : []),
    ],
    allUrlsToCheckForProdLeak: [
      { name: "DATABASE_URL", url: data.DATABASE_URL },
      { name: "SUPABASE_URL", url: data.SUPABASE_URL },
      { name: "REDIS_URL", url: data.REDIS_URL },
      { name: "STORAGE_ENDPOINT", url: data.STORAGE_ENDPOINT },
      { name: "STORAGE_BUCKET", url: data.STORAGE_BUCKET },
    ],
  });

  return data;
}

export function loadWorkerEnv(
  env: Record<string, string | undefined> = process.env
): WorkerEnv {
  assertNoSecretsInPublicEnv(env);
  const parsed = WorkerEnvSchema.safeParse(env);
  if (!parsed.success) {
    throw new SecurityConfigurationError(
      `Invalid worker configuration: ${parsed.error.issues
        .map((i) => `${i.path.join(".")}: ${i.message}`)
        .join("; ")}`
    );
  }
  const data = parsed.data;

  const workerUser = extractDbRoleName(data.WORKER_DATABASE_URL);
  if (workerUser !== "shadowroot_worker" && data.APP_ENV !== "development") {
    throw new SecurityConfigurationError(
      `Worker must connect using the dedicated shadowroot_worker role in ${data.APP_ENV} (got "${workerUser}").`
    );
  }
  if (data.DATABASE_URL) {
    const appUser = extractDbRoleName(data.DATABASE_URL);
    if (appUser === workerUser) {
      throw new SecurityConfigurationError(
        `Application and worker database identities must be separate (both configured as "${workerUser}").`
      );
    }
  }

  const httpsUrls: Array<{ name: string; url: string }> = [];
  if (data.OTEL_EXPORTER_OTLP_ENDPOINT) {
    httpsUrls.push({ name: "OTEL_EXPORTER_OTLP_ENDPOINT", url: data.OTEL_EXPORTER_OTLP_ENDPOINT });
  }
  const allUrlsToCheckForProdLeak: Array<{ name: string; url: string }> = [
    { name: "WORKER_DATABASE_URL", url: data.WORKER_DATABASE_URL },
    { name: "REDIS_URL", url: data.REDIS_URL },
  ];
  if (data.STORAGE_ENDPOINT) {
    httpsUrls.push({ name: "STORAGE_ENDPOINT", url: data.STORAGE_ENDPOINT });
    allUrlsToCheckForProdLeak.push({
      name: "STORAGE_ENDPOINT",
      url: data.STORAGE_ENDPOINT,
    });
  }
  if (data.STORAGE_BUCKET) {
    allUrlsToCheckForProdLeak.push({
      name: "STORAGE_BUCKET",
      url: data.STORAGE_BUCKET,
    });
  }

  assertTlsAndIsolation({
    appEnv: data.APP_ENV,
    vercelEnv: data.VERCEL_ENV,
    postgresUrls: [data.WORKER_DATABASE_URL],
    redisUrl: data.REDIS_URL,
    httpsUrls,
    allUrlsToCheckForProdLeak,
  });

  return data;
}

export function loadMigratorEnv(
  env: Record<string, string | undefined> = process.env
): MigratorEnv {
  const parsed = MigratorEnvSchema.safeParse(env);
  if (!parsed.success) {
    throw new SecurityConfigurationError(
      `Invalid migrator configuration: ${parsed.error.issues
        .map((i) => `${i.path.join(".")}: ${i.message}`)
        .join("; ")}`
    );
  }
  const data = parsed.data;
  assertTlsAndIsolation({
    appEnv: data.APP_ENV,
    vercelEnv: data.VERCEL_ENV,
    postgresUrls: [data.DATABASE_DIRECT_URL],
    httpsUrls: [],
    allUrlsToCheckForProdLeak: [
      { name: "DATABASE_DIRECT_URL", url: data.DATABASE_DIRECT_URL },
    ],
  });
  return data;
}
