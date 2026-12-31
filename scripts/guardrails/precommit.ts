import { execFileSync } from "node:child_process";

export interface Rejection {
  file: string;
  reason:
    | "protected local-data path"
    | "account-number-like pattern"
    | "export filename"
    | "secret-like pattern";
}

const protectedPathPatterns = [
  /^\.env(?:\.|$)/,
  /^data\//,
  /^imports\//,
  /^raw-imports\//,
  /^exports\//,
  /^snapshots\//,
  /^backups\//,
  /^models\//,
  /^eval-runs\//,
  /^evals\/(?:real|local)\//,
  /(?:^|\/)(?:[^/]+\.(?:db|sqlite|sqlite3|csv|bak|backup|dump|gguf|safetensors))$/i,
];

export function findPrecommitRejections(file: string, contents: string): Rejection[] {
  const rejections: Rejection[] = [];
  if (protectedPathPatterns.some((pattern) => pattern.test(file))) {
    rejections.push({ file, reason: "protected local-data path" });
  }
  if (file.startsWith("tests/")) {
    return rejections;
  }
  if (/\b(?:\d[ -]?){9,17}\d\b/.test(contents)) {
    rejections.push({ file, reason: "account-number-like pattern" });
  }
  if (/[^\s"'<>]+\.(?:csv|xlsx?|qfx|ofx)\b/i.test(contents)) {
    rejections.push({ file, reason: "export filename" });
  }
  if (
    /AKIA[0-9A-Z]{16}|-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----|(?:api[_-]?key|secret|password)\s*[:=]\s*["'][^"']{8,}["']/i.test(contents)
  ) {
    rejections.push({ file, reason: "secret-like pattern" });
  }
  return rejections;
}

function stagedFiles(): string[] {
  const output = execFileSync("git", ["diff", "--cached", "--name-only", "-z"], {
    encoding: "utf8",
  });
  return output.split("\0").filter(Boolean);
}

async function main(): Promise<void> {
  const rejections: Rejection[] = [];
  for (const file of stagedFiles()) {
    let contents: string;
    try {
      contents = execFileSync("git", ["show", `:${file}`], {
        encoding: "utf8",
        maxBuffer: 10 * 1024 * 1024,
      });
    } catch {
      rejections.push({ file, reason: "protected local-data path" });
      continue;
    }
    rejections.push(...findPrecommitRejections(file, contents));
  }

  if (rejections.length > 0) {
    for (const rejection of rejections) {
      console.error(`Pre-commit guardrail failed: ${rejection.file}: ${rejection.reason}`);
    }
    process.exitCode = 1;
    return;
  }
  console.log("Pre-commit guardrail passed: no staged local-data paths or secret-like patterns.");
}

void main();
