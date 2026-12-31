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

/**
 * Paths the repository deliberately tracks, mirroring the explicit
 * un-ignore rules in `.gitignore`. These are the only exemptions: a real
 * `.env`, a real export, or a database file is still refused.
 */
const allowedPaths = [
  /^\.env\.example$/,
  /^fixtures\/(?:.*\/)?[^/]+\.csv$/i,
];

/**
 * A sensitive variable assigned a value on one line, for example
 * `KEEL_ACCOUNT_SALT=abc123`. Commented-out lines and empty assignments are
 * not matches: the pattern requires a non-empty value after `=`.
 */
const sensitiveAssignmentPattern =
  /^\s*(?:export\s+)?([A-Za-z0-9_]*(?:SALT|SECRET|TOKEN|PASSWORD))\s*=\s*(.*)$/i;

/**
 * Values that are obviously placeholders rather than real secrets. These are
 * allowed so `.env.example` can show the shape of a setting.
 */
const placeholderValuePattern =
  /^(?:replace[-_ ]?with|your[-_ ]|changeme|change[-_ ]?me|example|placeholder|todo|none|null|xxx+|<[^>]*>|\$\{[^}]*\}|\.\.\.)/i;

function hasRealSensitiveAssignment(contents: string): boolean {
  for (const line of contents.split(/\r\n|\n|\r/)) {
    const trimmed = line.trim();
    if (trimmed === "" || trimmed.startsWith("#")) continue;
    const match = sensitiveAssignmentPattern.exec(line);
    if (!match) continue;
    const rawValue = match[2].trim();
    if (rawValue === "") continue;
    const unquoted = rawValue.replace(/^["']|["']$/g, "").trim();
    if (unquoted === "") continue;
    if (placeholderValuePattern.test(unquoted)) continue;
    return true;
  }
  return false;
}

export function findPrecommitRejections(file: string, contents: string): Rejection[] {
  const rejections: Rejection[] = [];
  const allowed = allowedPaths.some((pattern) => pattern.test(file));
  if (!allowed && protectedPathPatterns.some((pattern) => pattern.test(file))) {
    rejections.push({ file, reason: "protected local-data path" });
  }
  if (file.startsWith("tests/")) {
    return rejections;
  }
  if (/\b(?:\d[ -]?){9,17}\d\b/.test(contents)) {
    rejections.push({ file, reason: "account-number-like pattern" });
  }
  const exportNames = [...contents.matchAll(/[^\s"'<>]+\.(?:csv|xlsx?|qfx|ofx)\b/gi)]
    .map((match) => match[0].replace(/^[`'"(]+/, ""))
    // Glob patterns such as `*.csv` are ignore rules, not export filenames.
    .filter((name) => !/[*?]/.test(name))
    // The synthetic fixture path is tracked on purpose.
    .filter((name) => !/^fixtures\//i.test(name));
  if (exportNames.length > 0) {
    rejections.push({ file, reason: "export filename" });
  }
  if (
    /AKIA[0-9A-Z]{16}|-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----|(?:api[_-]?key|secret|password)\s*[:=]\s*["'][^"']{8,}["']/i.test(contents)
  ) {
    rejections.push({ file, reason: "secret-like pattern" });
  }
  if (hasRealSensitiveAssignment(contents)) {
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
  const files = stagedFiles();
  if (files.length === 0) {
    console.log("Pre-commit guardrail: no staged files; nothing checked.");
    return;
  }

  const rejections: Rejection[] = [];
  for (const file of files) {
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
