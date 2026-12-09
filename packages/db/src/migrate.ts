import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadMigratorEnv } from "@shadowroot/config";
import { sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { createMigrationClient, type ManagedDbHandle } from "./client.js";

const MIGRATION_ADVISORY_LOCK_ID = 84729104;

export function getDefaultMigrationsFolder(): string {
  const here = path.dirname(fileURLToPath(import.meta.url));
  return path.resolve(here, "../migrations");
}

export async function runMigrations(options?: {
  directDatabaseUrl?: string;
  appEnv?: "development" | "staging" | "production";
  migrationsFolder?: string;
}): Promise<{ durationMs: number }> {
  const env =
    options?.directDatabaseUrl && options?.appEnv
      ? {
          DATABASE_DIRECT_URL: options.directDatabaseUrl,
          APP_ENV: options.appEnv,
        }
      : loadMigratorEnv();

  const folder = options?.migrationsFolder ?? getDefaultMigrationsFolder();
  const handle: ManagedDbHandle = createMigrationClient(
    env.DATABASE_DIRECT_URL,
    env.APP_ENV
  );
  const startedAt = Date.now();

  try {
    await handle.db.execute(
      sql`select pg_advisory_lock(${MIGRATION_ADVISORY_LOCK_ID})`
    );
    await migrate(handle.db, { migrationsFolder: folder });
    return { durationMs: Date.now() - startedAt };
  } finally {
    try {
      await handle.db.execute(
        sql`select pg_advisory_unlock(${MIGRATION_ADVISORY_LOCK_ID})`
      );
    } catch {
      // Connection may already be closing.
    }
    await handle.close();
  }
}

const isCliEntry =
  typeof process !== "undefined" &&
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isCliEntry) {
  runMigrations()
    .then(({ durationMs }) => {
      console.log(
        JSON.stringify({
          event: "db_migrations_completed",
          durationMs,
        })
      );
      process.exit(0);
    })
    .catch((err) => {
      console.error("Migration failed:", err);
      process.exit(1);
    });
}
