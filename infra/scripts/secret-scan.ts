import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const ROOT = process.cwd();

const IGNORED_DIRS = new Set([
  ".git",
  "node_modules",
  ".next",
  "dist",
  "build",
  "coverage",
  ".turbo",
]);

const IGNORED_FILES = new Set(["package-lock.json"]);

const ALLOWED_ENV_FILES = new Set([
  ".env.example",
  ".env.worker.example",
  ".env.development.example",
  ".env.staging.example",
  ".env.production.example",
]);

const SECRET_RULES: Array<{ name: string; regex: RegExp }> = [
  {
    name: "Private Key Block",
    regex: /-----BEGIN (?:RSA |EC |OPENSSH |PGP )?PRIVATE KEY-----/,
  },
  {
    name: "AWS Access Key ID",
    regex: /\bAKIA[0-9A-Z]{16}\b/,
  },
  {
    name: "Supabase Secret Key",
    regex: /\bsb_secret_[A-Za-z0-9_-]{12,}\b/,
  },
  {
    name: "OpenAI / Provider Secret Token",
    regex: /\bsk-(?:proj-|live-|ant-)?[A-Za-z0-9_-]{24,}\b/,
  },
  {
    name: "GitHub Personal Access Token",
    regex: /\bgh[pousr]_[A-Za-z0-9]{20,}\b/,
  },
  {
    name: "Redis Connection Password",
    regex: /\brediss?:\/\/[^:\s"']*:[^@\s"']{8,}@[^\s"']+/,
  },
];

function isGitIgnored(relPath: string): boolean {
  try {
    execFileSync("git", ["check-ignore", "-q", relPath], {
      cwd: ROOT,
      stdio: "ignore",
    });
    return true;
  } catch {
    return false;
  }
}

interface Finding {
  file: string;
  line: number;
  rule: string;
}

function walkFiles(dir: string, out: string[] = []): string[] {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    if (IGNORED_DIRS.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkFiles(full, out);
    } else if (entry.isFile()) {
      if (IGNORED_FILES.has(entry.name)) continue;
      out.push(full);
    }
  }
  return out;
}

function scanRepository(): Finding[] {
  const findings: Finding[] = [];
  const files = walkFiles(ROOT);

  for (const fullPath of files) {
    const rel = path.relative(ROOT, fullPath).replace(/\\/g, "/");
    const base = path.basename(fullPath);

    if (base.startsWith(".env") && !ALLOWED_ENV_FILES.has(base)) {
      if (isGitIgnored(rel)) {
        continue;
      }
      findings.push({
        file: rel,
        line: 1,
        rule: "Unallowed committed .env file",
      });
      continue;
    }

    // Skip binary files by extension
    if (/\.(png|jpg|jpeg|gif|ico|woff2?|pdf|zip|gz)$/i.test(base)) {
      continue;
    }

    const content = fs.readFileSync(fullPath, "utf8");
    const lines = content.split(/\r?\n/);

    // Allow intentional test fixtures that construct synthetic tokens in unit tests
    const isSecretScannerSelf = rel === "infra/scripts/secret-scan.ts";
    if (isSecretScannerSelf) continue;

    lines.forEach((lineText, idx) => {
      for (const rule of SECRET_RULES) {
        if (rule.regex.test(lineText)) {
          // Ignore explicit synthetic test placeholders
          if (
            lineText.includes("SYNTHETIC_TEST_ONLY") ||
            lineText.includes("replace-with-") ||
            lineText.includes("_change_me") ||
            lineText.includes("<password>") ||
            lineText.includes(":****@")
          ) {
            continue;
          }
          findings.push({
            file: rel,
            line: idx + 1,
            rule: rule.name,
          });
        }
      }
    });
  }

  return findings;
}

const findings = scanRepository();
if (findings.length > 0) {
  console.error("SECRET SCAN FAILED. Findings:");
  for (const f of findings) {
    console.error(` - ${f.file}:${f.line} [${f.rule}]`);
  }
  process.exit(1);
}

console.log("Secret scan passed: 0 secret findings.");
