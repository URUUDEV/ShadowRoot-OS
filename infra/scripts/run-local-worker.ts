import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { loadLocalWorkerDotEnvFiles } from "./worker-env-loader.js";

function main(): void {
  const repoRoot = process.cwd();
  const { loadedFiles } = loadLocalWorkerDotEnvFiles(repoRoot);

  if (!process.env.WORKER_DATABASE_URL) {
    console.error(
      "[shadowroot-worker] Missing WORKER_DATABASE_URL. Configure it in .env.worker.local (see .env.worker.example) using the dedicated shadowroot_worker role."
    );
    process.exit(1);
  }

  const workerEntry = path.resolve(repoRoot, "apps/worker/dist/index.js");
  if (!fs.existsSync(workerEntry)) {
    console.error(
      "[shadowroot-worker] Compiled worker entrypoint not found at apps/worker/dist/index.js. Run `npm run build:packages && npm run build --workspace=@shadowroot/worker` first."
    );
    process.exit(1);
  }

  console.log(
    JSON.stringify({
      service: "shadowroot-worker-launcher",
      mode: "option-a-self-hosted",
      loadedEnvFiles: loadedFiles,
      appEnv: process.env.APP_ENV ?? "unset",
      gatewayMode: process.env.AI_GATEWAY_MODE ?? "mock",
    })
  );

  const child = spawn(process.execPath, [workerEntry], {
    cwd: repoRoot,
    env: process.env,
    stdio: "inherit",
  });

  const forwardSignal = (sig: NodeJS.Signals) => {
    if (!child.killed) {
      child.kill(sig);
    }
  };

  process.on("SIGINT", () => forwardSignal("SIGINT"));
  process.on("SIGTERM", () => forwardSignal("SIGTERM"));

  child.on("exit", (code) => {
    process.exit(code ?? 0);
  });
}

main();
