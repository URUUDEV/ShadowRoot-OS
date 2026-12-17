import fs from "node:fs";
import path from "node:path";
import {
  loadMigratorEnv,
  loadPublicEnv,
  loadWebServerEnv,
  loadWorkerEnv,
  type AppEnv,
} from "@shadowroot/config";
import { createMigrationClient } from "@shadowroot/db";
import { createRedisClient } from "@shadowroot/queue";
import { S3PrivateObjectStorage } from "@shadowroot/storage";
import { sql } from "drizzle-orm";

interface CliOptions {
  env: AppEnv;
  mode: "static" | "live";
  envFile?: string;
}

function parseArgs(argv: string[]): CliOptions {
  let env: AppEnv = "development";
  let mode: "static" | "live" = "static";
  let envFile: string | undefined;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--env" && argv[i + 1]) {
      const val = argv[++i];
      if (val !== "development" && val !== "staging" && val !== "production") {
        throw new Error(`Invalid --env value: "${val}"`);
      }
      env = val;
    } else if (arg === "--mode" && argv[i + 1]) {
      const val = argv[++i];
      if (val !== "static" && val !== "live") {
        throw new Error(`Invalid --mode value: "${val}"`);
      }
      mode = val;
    } else if (arg === "--env-file" && argv[i + 1]) {
      envFile = argv[++i];
    }
  }

  return { env, mode, envFile };
}

function parseEnvFile(filePath: string): Record<string, string> {
  const raw = fs.readFileSync(filePath, "utf8");
  const result: Record<string, string> = {};
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eqIdx = trimmed.indexOf("=");
    if (eqIdx <= 0) continue;
    const key = trimmed.slice(0, eqIdx).trim();
    const val = trimmed.slice(eqIdx + 1).trim();
    result[key] = val;
  }
  return result;
}

function verifyMigrationsExist(): void {
  const journalPath = path.resolve(
    process.cwd(),
    "packages/db/migrations/meta/_journal.json"
  );
  if (!fs.existsSync(journalPath)) {
    throw new Error(`Missing Drizzle migration journal at ${journalPath}`);
  }
  const journal = JSON.parse(fs.readFileSync(journalPath, "utf8")) as {
    entries?: Array<{ tag: string }>;
  };
  if (!journal.entries || journal.entries.length === 0) {
    throw new Error("Drizzle migration journal has 0 entries.");
  }
  for (const entry of journal.entries) {
    const sqlPath = path.resolve(
      process.cwd(),
      `packages/db/migrations/${entry.tag}.sql`
    );
    if (!fs.existsSync(sqlPath)) {
      throw new Error(`Missing migration SQL file: ${sqlPath}`);
    }
  }
}

async function runValidation(): Promise<void> {
  const opts = parseArgs(process.argv.slice(2));
  const defaultTemplate = path.resolve(
    process.cwd(),
    `.env.${opts.env}.example`
  );

  const rawEnv: Record<string, string | undefined> = opts.envFile
    ? { ...parseEnvFile(path.resolve(process.cwd(), opts.envFile)) }
    : opts.mode === "static" && fs.existsSync(defaultTemplate)
      ? { ...parseEnvFile(defaultTemplate) }
      : { ...process.env };

  rawEnv.APP_ENV = opts.env;
  rawEnv.NEXT_PUBLIC_APP_ENV = opts.env;

  const publicEnv = loadPublicEnv(rawEnv);
  const webEnv = loadWebServerEnv(rawEnv);
  const workerEnv = loadWorkerEnv(rawEnv);
  const migratorEnv = loadMigratorEnv(rawEnv);

  verifyMigrationsExist();

  console.log(
    JSON.stringify({
      stage: "static_validation",
      status: "passed",
      appEnv: publicEnv.NEXT_PUBLIC_APP_ENV,
      distinctRolesVerified: true,
      tlsEnforced: opts.env !== "development",
    })
  );

  if (opts.mode === "static") {
    return;
  }

  // Live connectivity checks
  const dbHandle = createMigrationClient(
    migratorEnv.DATABASE_DIRECT_URL,
    migratorEnv.APP_ENV
  );
  const redis = createRedisClient({
    redisUrl: webEnv.REDIS_URL,
    appEnv: webEnv.APP_ENV,
    role: "producer",
  });
  const storage = new S3PrivateObjectStorage({
    appEnv: workerEnv.APP_ENV,
    endpoint: workerEnv.STORAGE_ENDPOINT,
    region: workerEnv.STORAGE_REGION,
    bucket: workerEnv.STORAGE_BUCKET,
    accessKeyId: workerEnv.STORAGE_ACCESS_KEY_ID,
    secretAccessKey: workerEnv.STORAGE_SECRET_ACCESS_KEY,
    forcePathStyle: workerEnv.STORAGE_FORCE_PATH_STYLE,
    defaultPresignTtlSeconds: workerEnv.STORAGE_PRESIGN_TTL_SECONDS,
    kmsKeyId: workerEnv.STORAGE_KMS_KEY_ID,
  });

  try {
    await dbHandle.db.execute(sql`select 1 as ok`);
    await redis.connect();
    const pong = await redis.ping();
    if (pong !== "PONG") {
      throw new Error(`Unexpected Redis PING response: "${pong}"`);
    }
    await storage.verifyBucketConnectivity();

    console.log(
      JSON.stringify({
        stage: "live_validation",
        status: "passed",
        postgres: "connected",
        redis: "connected",
        storage: "connected",
      })
    );
  } finally {
    await dbHandle.close().catch(() => undefined);
    await redis.quit().catch(() => undefined);
  }
}

function connectionFailureKind(error: unknown): string | undefined {
  let cause = error;
  for (let depth = 0; depth < 4 && cause && typeof cause === "object"; depth++) {
    if ("message" in cause && typeof cause.message === "string") {
      const message = cause.message;
      if (/tenant or user not found|tenant not found|user not found/i.test(message)) return "pooler-tenant-or-role-not-found";
      if (/password authentication failed|wrong password|authentication failed|invalid password/i.test(message)) return "authentication-failed";
      if (/cannot log in|not permitted to log in|login is disabled/i.test(message)) return "role-login-disabled";
      if (/ssl|certificate|tls/i.test(message)) return "tls-failure";
      if (/timeout|timed out/i.test(message)) return "connection-timeout";
      if (/connection refused|network is unreachable/i.test(message)) return "network-unreachable";
      if (/no more connections allowed|max client connections|too many connections/i.test(message)) return "pooler-connection-limit";
      if (/invalid user|invalid role|invalid tenant/i.test(message)) return "pooler-identity-invalid";
      if (/query_wait_timeout|backend connection|pooler error/i.test(message)) return "pooler-backend-error";
    }
    cause = "cause" in cause ? cause.cause : undefined;
  }
  return undefined;
}

function connectionErrorCode(error: unknown): string | undefined {
  let cause = error;
  for (let depth = 0; depth < 4 && cause && typeof cause === "object"; depth++) {
    if ("code" in cause && typeof cause.code === "string" &&
        /^[A-Z0-9_]{2,40}$/.test(cause.code)) return cause.code;
    cause = "cause" in cause ? cause.cause : undefined;
  }
  return undefined;
}

runValidation().catch((err) => {
  const code = connectionErrorCode(err);
  console.error(
    "Deployment validation failed:",
    err instanceof Error ? err.message : err
  );
  if (code) console.error("Underlying error code:", code);
  const kind = connectionFailureKind(err);
  if (kind) console.error("Connection failure category:", kind);
  process.exit(1);
});
