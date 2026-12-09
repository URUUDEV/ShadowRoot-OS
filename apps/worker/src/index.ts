import http from "node:http";
import {
  CentralModelGateway,
  type ModelProviderAdapter,
} from "@shadowroot/ai-gateway";
import { loadWorkerEnv } from "@shadowroot/config";
import { createWorkerDbClient } from "@shadowroot/db";
import {
  createLogger,
  initObservability,
  shutdownObservability,
} from "@shadowroot/observability";
import {
  AGENT_ORCHESTRATION_QUEUE,
  createRedisClient,
  getBullMqPrefix,
} from "@shadowroot/queue";
import { Worker } from "bullmq";
import { createAgentTaskProcessor } from "./processors/agent-task.processor.js";

function createBootstrapModelProviders(): ModelProviderAdapter[] {
  const localProvider: ModelProviderAdapter = {
    id: "local-sandbox-gateway",
    locality: "local",
    zeroDataRetention: true,
    supportedCapabilities: ["reasoning", "classification", "summarization"],
    defaultModelId: "shadowroot-policy-model-v1",
    async invoke(req) {
      return {
        content: `[local-gateway:${req.modelId}] Processed ${req.messages.length} messages cleanly.`,
        usage: { inputTokens: 16, outputTokens: 12 },
      };
    },
  };
  return [localProvider];
}

async function main(): Promise<void> {
  const env = loadWorkerEnv();
  initObservability({
    serviceName: `${env.OTEL_SERVICE_NAME}-worker`,
    environment: env.APP_ENV,
    otlpEndpoint: env.OTEL_EXPORTER_OTLP_ENDPOINT,
  });

  const logger = createLogger("shadowroot-worker", env.OTEL_LOG_LEVEL);
  const dbHandle = createWorkerDbClient(env.WORKER_DATABASE_URL, env.APP_ENV);
  const redis = createRedisClient({
    redisUrl: env.REDIS_URL,
    appEnv: env.APP_ENV,
    role: "worker",
  });

  const modelGateway = new CentralModelGateway({
    providers: createBootstrapModelProviders(),
    logger,
  });

  const processor = createAgentTaskProcessor({
    db: dbHandle.db,
    modelGateway,
    envAllowExternalSecurityData: env.AI_ALLOW_EXTERNAL_SECURITY_DATA,
  });

  const worker = new Worker(AGENT_ORCHESTRATION_QUEUE, processor, {
    connection: redis,
    prefix: getBullMqPrefix(env.APP_ENV),
    concurrency: env.WORKER_CONCURRENCY,
  });

  worker.on("failed", (job, err) => {
    logger.error("Worker job failed", {
      jobId: job?.id,
      error: err.message,
    });
  });

  const healthServer = http.createServer((req, res) => {
    if (req.url === "/healthz") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({
          status: "ok",
          service: "shadowroot-worker",
          environment: env.APP_ENV,
        })
      );
      return;
    }
    res.writeHead(404);
    res.end();
  });

  healthServer.listen(env.WORKER_HEALTH_PORT, env.WORKER_HEALTH_HOST, () => {
    logger.info("Shadowroot worker online", {
      environment: env.APP_ENV,
      healthHost: env.WORKER_HEALTH_HOST,
      healthPort: env.WORKER_HEALTH_PORT,
      concurrency: env.WORKER_CONCURRENCY,
    });
  });

  const shutdown = async (signal: string): Promise<void> => {
    logger.info("Shutting down worker gracefully", { signal });
    await worker.close();
    await redis.quit();
    await dbHandle.close();
    healthServer.close();
    await shutdownObservability();
    process.exit(0);
  };

  process.on("SIGINT", () => void shutdown("SIGINT"));
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
}

main().catch((err) => {
  console.error("Worker startup failure:", err);
  process.exit(1);
});
