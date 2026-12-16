import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

function resolveDockerRuntime(): {
  dockerBinary: string | null;
  dockerGui: string | null;
  env: NodeJS.ProcessEnv;
} {
  const env = { ...process.env };
  let dockerBinary: string | null = null;
  let dockerGui: string | null = null;

  if (process.platform === "win32") {
    const candidateBins = [
      process.env.LOCALAPPDATA
        ? path.join(
            process.env.LOCALAPPDATA,
            "Programs",
            "DockerDesktop",
            "resources",
            "bin"
          )
        : "",
      "C:\\Program Files\\Docker\\Docker\\resources\\bin",
    ].filter(Boolean);

    const existingPath = env.PATH ?? env.Path ?? "";
    for (const dir of candidateBins) {
      const exe = path.join(dir, "docker.exe");
      if (fs.existsSync(exe)) {
        dockerBinary = exe;
        if (!existingPath.toLowerCase().includes(dir.toLowerCase())) {
          env.PATH = `${dir};${existingPath}`;
          if ("Path" in env) {
            env.Path = env.PATH;
          }
        }
        break;
      }
    }

    const candidateGuis = [
      process.env.LOCALAPPDATA
        ? path.join(
            process.env.LOCALAPPDATA,
            "Programs",
            "DockerDesktop",
            "Docker Desktop.exe"
          )
        : "",
      "C:\\Program Files\\Docker\\Docker\\Docker Desktop.exe",
    ].filter(Boolean);

    for (const gui of candidateGuis) {
      if (fs.existsSync(gui)) {
        dockerGui = gui;
        break;
      }
    }
  } else {
    const which = spawnSync("which", ["docker"], { encoding: "utf8" });
    if (which.status === 0 && which.stdout.trim()) {
      dockerBinary = which.stdout.trim();
    }
  }

  return { dockerBinary, dockerGui, env };
}

function readHiddenPassword(promptText: string): Promise<string> {
  return new Promise((resolve, reject) => {
    process.stdout.write(promptText);

    if (!process.stdin.isTTY) {
      let buffered = "";
      process.stdin.setEncoding("utf8");
      process.stdin.resume();
      process.stdin.on("data", (chunk: string) => {
        buffered += chunk;
      });
      process.stdin.on("end", () => {
        process.stdout.write("\n");
        resolve(buffered.trim());
      });
      return;
    }

    const stdin = process.stdin;
    const wasRaw = stdin.isRaw;
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding("utf8");

    let value = "";
    const onData = (ch: string) => {
      for (const c of ch) {
        if (c === "\r" || c === "\n" || c === "\u0004") {
          stdin.setRawMode(Boolean(wasRaw));
          stdin.pause();
          stdin.removeListener("data", onData);
          process.stdout.write("\n");
          resolve(value.trim());
          return;
        }
        if (c === "\u0003") {
          stdin.setRawMode(Boolean(wasRaw));
          stdin.pause();
          stdin.removeListener("data", onData);
          process.stdout.write("\n");
          reject(new Error("Setup cancelled by user (Ctrl+C)."));
          return;
        }
        if (c === "\u007f" || c === "\b") {
          if (value.length > 0) {
            value = value.slice(0, -1);
          }
          continue;
        }
        value += c;
      }
    };

    stdin.on("data", onData);
  });
}

function runSyncCommand(
  cmd: string,
  args: string[],
  env: NodeJS.ProcessEnv
): number {
  const res = spawnSync(cmd, args, {
    cwd: process.cwd(),
    env,
    stdio: "inherit",
    shell: false,
  });
  return res.status ?? 1;
}

function isDockerDaemonReady(
  dockerBinary: string,
  env: NodeJS.ProcessEnv
): boolean {
  const res = spawnSync(dockerBinary, ["info"], {
    cwd: process.cwd(),
    env,
    stdio: "ignore",
    shell: false,
  });
  return res.status === 0;
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function main(): Promise<void> {
  const isDryRun = process.argv.includes("--dry-run");
  const repoRoot = process.cwd();
  const workerEnvPath = path.resolve(repoRoot, ".env.worker.local");

  console.log("");
  console.log("==============================================================");
  console.log(" SHADOWROOT OS - Option A Local / Docker Worker Setup");
  console.log("==============================================================");
  console.log("");

  const { dockerBinary, dockerGui, env } = resolveDockerRuntime();

  if (isDryRun) {
    console.log(
      JSON.stringify({
        status: "DRY_RUN_OK",
        hasWorkerEnvFile: fs.existsSync(workerEnvPath),
        dockerFound: Boolean(dockerBinary),
      })
    );
    return;
  }

  let hasWorkerDbUrl = false;
  if (fs.existsSync(workerEnvPath)) {
    const existing = fs.readFileSync(workerEnvPath, "utf8");
    hasWorkerDbUrl = /^WORKER_DATABASE_URL=.+/m.test(existing);
  }

  if (hasWorkerDbUrl && !process.argv.includes("--reset-password")) {
    console.log(
      "[1/4] Found existing .env.worker.local (pass --reset-password to overwrite)."
    );
  } else {
    console.log("[1/4] Configure dedicated shadowroot_worker database credential");
    console.log(
      "      Ensure you have set the role password in Supabase SQL Editor:"
    );
    console.log(
      "      https://supabase.com/dashboard/project/cduawuibsrcngllaavop/sql/new"
    );
    console.log(
      "      ALTER ROLE shadowroot_worker WITH PASSWORD '<your-strong-unique-password>';"
    );
    console.log("");

    const password = await readHiddenPassword(
      "      Enter shadowroot_worker password (typing hidden): "
    );
    if (!password) {
      console.error(
        "Password cannot be empty. Re-run `npm run worker:setup` when ready."
      );
      process.exit(1);
    }

    const encoded = encodeURIComponent(password);
    const lines = [
      `WORKER_DATABASE_URL=postgresql://shadowroot_worker.cduawuibsrcngllaavop:${encoded}@aws-1-eu-west-1.pooler.supabase.com:6543/postgres?sslmode=require`,
      "AI_GATEWAY_MODE=mock",
      "AI_ALLOW_EXTERNAL_SECURITY_DATA=false",
      "WORKER_CONCURRENCY=4",
      "WORKER_HEALTH_HOST=127.0.0.1",
      "WORKER_HEALTH_PORT=8081",
      "",
    ];
    fs.writeFileSync(workerEnvPath, lines.join("\n"), { encoding: "utf8" });
    console.log("      Saved .env.worker.local (gitignored).");
  }

  console.log("");
  console.log(
    "[2/4] Verifying live Redis Cloud BullMQ and Supabase shadowroot_worker role..."
  );
  const tsxCli = path.resolve(repoRoot, "node_modules/tsx/dist/cli.mjs");
  const verifyCode = runSyncCommand(
    process.execPath,
    [tsxCli, "infra/scripts/verify-worker-runtime.ts"],
    env
  );
  if (verifyCode !== 0) {
    console.error(
      "Live worker verification failed. If the password was wrong, run `npm run worker:setup -- --reset-password`."
    );
    process.exit(verifyCode);
  }

  if (!dockerBinary) {
    console.log("");
    console.log(
      "[3/4] Docker CLI not found; starting direct Node.js worker instead..."
    );
    const startCode = runSyncCommand(
      process.execPath,
      [tsxCli, "infra/scripts/run-local-worker.ts"],
      env
    );
    process.exit(startCode);
  }

  console.log("");
  console.log("[3/4] Checking Docker Desktop Linux engine...");
  if (!isDockerDaemonReady(dockerBinary, env)) {
    if (dockerGui) {
      console.log("      Starting Docker Desktop...");
      const detached = spawn(dockerGui, [], {
        detached: true,
        stdio: "ignore",
      });
      detached.unref();
    }

    let ready = false;
    for (let attempt = 1; attempt <= 36; attempt += 1) {
      await delay(5000);
      if (isDockerDaemonReady(dockerBinary, env)) {
        ready = true;
        break;
      }
      console.log(`      Waiting for Docker Engine (${attempt * 5}s)...`);
    }

    if (!ready) {
      console.error(
        "Docker Desktop engine did not become ready in time. Open Docker Desktop, wait until Engine is running, and re-run `npm run worker:setup`."
      );
      process.exit(1);
    }
  }
  console.log("      Docker Engine is active.");

  console.log("");
  console.log(
    "[4/4] Building and starting hardened shadowroot-selfhosted-worker container..."
  );
  const composeCode = runSyncCommand(
    dockerBinary,
    [
      "compose",
      "-f",
      "infra/docker/docker-compose.worker.yml",
      "up",
      "-d",
      "--build",
    ],
    env
  );

  if (composeCode !== 0) {
    console.error("");
    console.error(
      "NOTE: If Docker Hub image pull failed with 'x509: certificate signed by unknown authority':"
    );
    console.error(
      "  1. Open Docker Desktop -> Settings -> General (or Resources -> Proxies)"
    );
    console.error(
      "  2. Enable 'Use system certificates' -> click Apply & Restart"
    );
    console.error(
      "  3. Or run the worker directly without Docker right now via: npm run worker:start"
    );
    process.exit(composeCode);
  }

  console.log("");
  console.log("Shadowroot OS Option A Docker Worker is LIVE!");
  console.log("  Container status : npm run worker:docker:ps");
  console.log("  Follow live logs : npm run worker:docker:logs");
  console.log("  Health endpoint  : http://127.0.0.1:8081/healthz");
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
