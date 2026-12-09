import { SecurityConfigurationError, type AppEnv } from "@shadowroot/config";
import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import postgres, { type Sql } from "postgres";
import * as schema from "./schema.js";

if (typeof (globalThis as { window?: unknown }).window !== "undefined") {
  throw new Error(
    "Security violation: @shadowroot/db must never be imported in browser code."
  );
}

export type ShadowrootDb = PostgresJsDatabase<typeof schema>;

export interface ManagedDbHandle {
  db: ShadowrootDb;
  sql: Sql;
  close: () => Promise<void>;
}

function resolveSslOption(
  connectionUrl: string,
  appEnv: AppEnv
): "require" | "verify-full" | false {
  const parsed = new URL(connectionUrl);
  const sslMode = parsed.searchParams.get("sslmode");

  if (appEnv === "staging" || appEnv === "production") {
    if (sslMode !== "require" && sslMode !== "verify-full") {
      throw new SecurityConfigurationError(
        `Managed PostgreSQL requires sslmode=require or sslmode=verify-full in ${appEnv}.`
      );
    }
    return sslMode === "verify-full" ? "verify-full" : "require";
  }

  if (sslMode === "verify-full") return "verify-full";
  if (sslMode === "require") return "require";
  return false;
}

/**
 * Pooled client for Next.js server-side services using shadowroot_app.
 * Uses prepare: false for compatibility with transaction-mode poolers (PgBouncer / Supavisor).
 */
export function createAppDbClient(
  databaseUrl: string,
  appEnv: AppEnv
): ManagedDbHandle {
  const sql = postgres(databaseUrl, {
    max: 10,
    idle_timeout: 20,
    connect_timeout: 10,
    prepare: false,
    ssl: resolveSslOption(databaseUrl, appEnv),
  });

  const db = drizzle(sql, { schema });
  return {
    db,
    sql,
    close: () => sql.end({ timeout: 5 }),
  };
}

/**
 * Dedicated pooled client for background worker containers using shadowroot_worker.
 * Enforces separate DB identity from the web application role.
 */
export function createWorkerDbClient(
  workerDatabaseUrl: string,
  appEnv: AppEnv
): ManagedDbHandle {
  const parsed = new URL(workerDatabaseUrl);
  const username = decodeURIComponent(parsed.username);
  if (appEnv !== "development" && username !== "shadowroot_worker") {
    throw new SecurityConfigurationError(
      `Worker DB client must authenticate as shadowroot_worker in ${appEnv} (got "${username}").`
    );
  }

  const sql = postgres(workerDatabaseUrl, {
    max: 5,
    idle_timeout: 30,
    connect_timeout: 10,
    prepare: false,
    ssl: resolveSslOption(workerDatabaseUrl, appEnv),
  });

  const db = drizzle(sql, { schema });
  return {
    db,
    sql,
    close: () => sql.end({ timeout: 5 }),
  };
}

/**
 * Direct single-connection client for Drizzle schema migrations using shadowroot_migrator.
 */
export function createMigrationClient(
  directDatabaseUrl: string,
  appEnv: AppEnv
): ManagedDbHandle {
  const sql = postgres(directDatabaseUrl, {
    max: 1,
    idle_timeout: 10,
    connect_timeout: 15,
    prepare: true,
    ssl: resolveSslOption(directDatabaseUrl, appEnv),
  });

  const db = drizzle(sql, { schema });
  return {
    db,
    sql,
    close: () => sql.end({ timeout: 5 }),
  };
}
