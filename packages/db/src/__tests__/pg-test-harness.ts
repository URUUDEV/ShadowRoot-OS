import { execFileSync } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import postgres from "postgres";
import { runMigrations } from "../migrate.js";

const PG_BIN_DIR =
  process.env.POSTGRES_BIN_DIR ?? "C:\\Program Files\\PostgreSQL\\18\\bin";

function findExecutable(name: string): string {
  const exe = process.platform === "win32" ? `${name}.exe` : name;
  return path.join(PG_BIN_DIR, exe);
}

async function getFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on("error", reject);
    srv.listen(0, "127.0.0.1", () => {
      const addr = srv.address();
      if (!addr || typeof addr === "string") {
        srv.close(() => reject(new Error("Could not acquire ephemeral port")));
        return;
      }
      const port = addr.port;
      srv.close(() => resolve(port));
    });
  });
}

export interface PostgresTestCluster {
  adminUrl: string;
  appUrl: string;
  workerUrl: string;
  stop: () => Promise<void>;
}

/**
 * Starts an isolated local PostgreSQL 18 cluster (or connects to TEST_DATABASE_ADMIN_URL in CI),
 * initializes least-privilege roles from 01-roles.sql, and runs all Drizzle migrations.
 */
export async function startPostgresTestCluster(): Promise<PostgresTestCluster> {
  const repoRoot = path.resolve(import.meta.dirname, "../../../..");
  const rolesSqlPath = path.join(
    repoRoot,
    "infra/docker/postgres-init/01-roles.sql"
  );
  const rolesSql = fs.readFileSync(rolesSqlPath, "utf8");

  let tempDataDir: string | null = null;
  let adminUrl = process.env.TEST_DATABASE_ADMIN_URL ?? "";
  let appUrl = "";
  let workerUrl = "";

  if (!adminUrl) {
    const initdb = findExecutable("initdb");
    const pgCtl = findExecutable("pg_ctl");
    if (!fs.existsSync(initdb) || !fs.existsSync(pgCtl)) {
      throw new Error(
        `PostgreSQL binaries not found at ${PG_BIN_DIR} and TEST_DATABASE_ADMIN_URL is unset.`
      );
    }

    const port = await getFreePort();
    tempDataDir = fs.mkdtempSync(path.join(os.tmpdir(), "sr-pg18-"));
    const logFile = path.join(tempDataDir, "pg.log");

    execFileSync(
      initdb,
      [
        "-D",
        tempDataDir,
        "-U",
        "postgres",
        "-A",
        "trust",
        "--encoding=UTF8",
        "--locale=C",
      ],
      { stdio: "ignore" }
    );

    // IMPORTANT on Windows: stdio must be "ignore" so background postgres.exe
    // does not inherit Node pipe handles and hang execFileSync.
    execFileSync(
      pgCtl,
      [
        "-D",
        tempDataDir,
        "-l",
        logFile,
        "-w",
        "-o",
        `-h 127.0.0.1 -p ${port} -k ""`,
        "start",
      ],
      { stdio: "ignore" }
    );

    const stop = async () => {
      if (tempDataDir) {
        const pgCtlStop = findExecutable("pg_ctl");
        try {
          execFileSync(
            pgCtlStop,
            ["-D", tempDataDir, "-m", "immediate", "stop"],
            { stdio: "ignore" }
          );
        } catch {
          // Ignore if already stopped
        }
        fs.rmSync(tempDataDir, { recursive: true, force: true });
      }
    };

    try {
      const bootstrapSql = postgres(
        `postgresql://postgres@127.0.0.1:${port}/postgres?sslmode=disable`,
        { max: 1 }
      );
      try {
        await bootstrapSql.unsafe("CREATE DATABASE shadowroot_test");
      } finally {
        await bootstrapSql.end({ timeout: 5 });
      }

      adminUrl = `postgresql://postgres@127.0.0.1:${port}/shadowroot_test?sslmode=disable`;
      appUrl = `postgresql://shadowroot_app:dev_app_change_me@127.0.0.1:${port}/shadowroot_test?sslmode=disable`;
      workerUrl = `postgresql://shadowroot_worker:dev_worker_change_me@127.0.0.1:${port}/shadowroot_test?sslmode=disable`;

      const adminSql = postgres(adminUrl, { max: 1 });
      try {
        await adminSql.unsafe(rolesSql);
      } finally {
        await adminSql.end({ timeout: 5 });
      }

      await runMigrations({
        directDatabaseUrl: adminUrl,
        appEnv: "development",
      });

      return { adminUrl, appUrl, workerUrl, stop };
    } catch (err) {
      await stop();
      throw err;
    }
  } else {
    const parsed = new URL(adminUrl);
    const dbName = parsed.pathname.replace(/^\//, "");
    appUrl = `postgresql://shadowroot_app:dev_app_change_me@${parsed.hostname}:${parsed.port || "5432"}/${dbName}?sslmode=disable`;
    workerUrl = `postgresql://shadowroot_worker:dev_worker_change_me@${parsed.hostname}:${parsed.port || "5432"}/${dbName}?sslmode=disable`;

    const adminSql = postgres(adminUrl, { max: 1 });
    try {
      await adminSql.unsafe(rolesSql);
    } finally {
      await adminSql.end({ timeout: 5 });
    }

    await runMigrations({
      directDatabaseUrl: adminUrl,
      appEnv: "development",
    });

    return {
      adminUrl,
      appUrl,
      workerUrl,
      async stop() {},
    };
  }
}
