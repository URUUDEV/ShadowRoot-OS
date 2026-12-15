import fs from "node:fs";
import path from "node:path";

/**
 * Loads .env followed by optional .env.worker.local into process.env
 * without overwriting variables already explicitly exported in the shell.
 * Never logs or echoes loaded values.
 */
export function loadLocalWorkerDotEnvFiles(repoRoot = process.cwd()): {
  loadedFiles: string[];
} {
  const candidates = [".env.worker.local", ".env"];
  const shellDefined = new Set(Object.keys(process.env));
  const merged: Record<string, string> = {};
  const loadedFiles: string[] = [];

  // Read .env first, then .env.worker.local so .env.worker.local overrides .env
  for (const filename of [...candidates].reverse()) {
    const fullPath = path.resolve(repoRoot, filename);
    if (!fs.existsSync(fullPath)) {
      continue;
    }
    loadedFiles.push(filename);
    const content = fs.readFileSync(fullPath, "utf8");
    for (const rawLine of content.split(/\r?\n/)) {
      const trimmed = rawLine.trim();
      if (!trimmed || trimmed.startsWith("#")) {
        continue;
      }
      const eqIdx = trimmed.indexOf("=");
      if (eqIdx <= 0) {
        continue;
      }
      const key = trimmed.slice(0, eqIdx).trim();
      const rawValue = trimmed.slice(eqIdx + 1).trim();
      const unquoted = rawValue.replace(/^(['"])(.*)\1$/, "$2");
      if (/^[A-Z][A-Z0-9_]*$/.test(key)) {
        merged[key] = unquoted;
      }
    }
  }

  for (const [key, val] of Object.entries(merged)) {
    if (!shellDefined.has(key)) {
      process.env[key] = val;
    }
  }

  return { loadedFiles };
}
