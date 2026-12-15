import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

function resolveDockerRuntime(): {
  dockerBinary: string;
  env: NodeJS.ProcessEnv;
} {
  const env = { ...process.env };
  let dockerBinary = "docker";

  if (process.platform === "win32") {
    const candidateDirs = [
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
    for (const dir of candidateDirs) {
      const candidateExe = path.join(dir, "docker.exe");
      if (fs.existsSync(candidateExe)) {
        dockerBinary = candidateExe;
        if (!existingPath.toLowerCase().includes(dir.toLowerCase())) {
          env.PATH = `${dir};${existingPath}`;
          if ("Path" in env) {
            env.Path = env.PATH;
          }
        }
        break;
      }
    }
  }

  return { dockerBinary, env };
}

function main(): void {
  const action = process.argv[2] ?? "up";
  const composeFile = "infra/docker/docker-compose.worker.yml";

  let args: string[];
  if (action === "build") {
    args = ["compose", "-f", composeFile, "build"];
  } else if (action === "up") {
    if (!fs.existsSync(path.resolve(process.cwd(), ".env.worker.local"))) {
      console.error(
        "[shadowroot-docker-worker] Missing .env.worker.local (WORKER_DATABASE_URL is required before starting the container). Create .env.worker.local first."
      );
      process.exit(1);
    }
    args = ["compose", "-f", composeFile, "up", "-d", "--build"];
  } else if (action === "down") {
    args = ["compose", "-f", composeFile, "down"];
  } else if (action === "logs") {
    args = ["compose", "-f", composeFile, "logs", "-f", "--tail", "100"];
  } else if (action === "ps") {
    args = ["compose", "-f", composeFile, "ps"];
  } else {
    console.error(
      `Unknown action "${action}". Supported: build | up | down | logs | ps`
    );
    process.exit(1);
  }

  const { dockerBinary, env } = resolveDockerRuntime();
  const child = spawn(dockerBinary, args, {
    cwd: process.cwd(),
    env,
    stdio: "inherit",
    shell: false,
  });

  child.on("exit", (code) => {
    process.exit(code ?? 0);
  });
}

main();
