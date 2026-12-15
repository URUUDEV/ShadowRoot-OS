import { loadWorkerEnv, type AppEnv } from "@shadowroot/config";
import { createWorkerDbClient } from "@shadowroot/db";
import {
  createAgentOrchestrationQueue,
  createRedisClient,
  getBullMqPrefix,
} from "@shadowroot/queue";
import { sql } from "drizzle-orm";
import { loadLocalWorkerDotEnvFiles } from "./worker-env-loader.js";

async function verifyRedisAndQueue(params: {
  redisUrl: string;
  appEnv: AppEnv;
}) {
  const redis = createRedisClient({
    redisUrl: params.redisUrl,
    appEnv: params.appEnv,
    role: "worker",
  });
  const queue = createAgentOrchestrationQueue({
    connection: redis,
    appEnv: params.appEnv,
  });

  try {
    const pong = await redis.ping();
    const counts = await queue.getJobCounts(
      "waiting",
      "active",
      "completed",
      "failed",
      "delayed"
    );
    return {
      connected: pong === "PONG",
      bullMqPrefix: getBullMqPrefix(params.appEnv),
      queueCounts: counts,
    };
  } finally {
    await queue.close().catch(() => undefined);
    await redis.quit().catch(() => undefined);
  }
}

async function main(): Promise<void> {
  const { loadedFiles } = loadLocalWorkerDotEnvFiles();
  const appEnv = (process.env.APP_ENV ?? "development") as AppEnv;
  const redisUrl = process.env.REDIS_URL;

  if (!redisUrl) {
    console.error("REDIS_URL is missing in .env / .env.worker.local.");
    process.exit(1);
  }

  const redisStatus = await verifyRedisAndQueue({ redisUrl, appEnv });

  if (!process.env.WORKER_DATABASE_URL) {
    console.log(
      JSON.stringify(
        {
          status: "PARTIAL_READY_AWAITING_WORKER_DB_URL",
          loadedEnvFiles: loadedFiles,
          appEnv,
          redis: redisStatus,
          workerDatabase: {
            configured: false,
            requiredRole: "shadowroot_worker",
            hint: "Set WORKER_DATABASE_URL in .env.worker.local to complete worker DB verification.",
          },
        },
        null,
        2
      )
    );
    process.exit(0);
  }

  const workerEnv = loadWorkerEnv(process.env);
  const dbHandle = createWorkerDbClient(
    workerEnv.WORKER_DATABASE_URL,
    workerEnv.APP_ENV
  );

  try {
    const rows = await dbHandle.db.execute(
      sql`SELECT current_user AS role_name, rolsuper, rolbypassrls FROM pg_roles WHERE rolname = current_user`
    );
    const roleInfo = Array.from(rows)[0] as
      | { role_name: string; rolsuper: boolean; rolbypassrls: boolean }
      | undefined;

    if (
      !roleInfo ||
      roleInfo.role_name !== "shadowroot_worker" ||
      roleInfo.rolsuper ||
      roleInfo.rolbypassrls
    ) {
      throw new Error(
        `Unexpected worker database identity or privilege flags: ${JSON.stringify(roleInfo ?? null)}`
      );
    }

    console.log(
      JSON.stringify(
        {
          status: "READY",
          loadedEnvFiles: loadedFiles,
          appEnv: workerEnv.APP_ENV,
          aiGatewayMode: workerEnv.AI_GATEWAY_MODE,
          redis: redisStatus,
          workerDatabase: {
            configured: true,
            connectedRole: roleInfo.role_name,
            isSuperuser: roleInfo.rolsuper,
            bypassRls: roleInfo.rolbypassrls,
          },
        },
        null,
        2
      )
    );
  } finally {
    await dbHandle.close().catch(() => undefined);
  }
}

main().catch((err) => {
  console.error(
    JSON.stringify({
      status: "FAILED",
      error: err instanceof Error ? err.message : "Unknown verification failure",
    })
  );
  process.exit(1);
});
