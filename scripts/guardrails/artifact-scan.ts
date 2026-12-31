import { readdir, readFile, stat } from "node:fs/promises";
import path from "node:path";

export interface ScanHit {
  file: string;
  reason:
    | "non-demo dataset id"
    | "account-number-like pattern"
    | "export filename"
    | "secret-like string";
}

const allowedDemoMarkers = [
  "demo-portfolio",
  "Example Demo Portfolio",
  "Example Company A",
  "Example Company B",
];

function isBinary(buffer: Buffer): boolean {
  return buffer.includes(0);
}

export function findArtifactHits(file: string, contents: string): ScanHit[] {
  if (
    allowedDemoMarkers.some((marker) => contents.includes(marker))
  ) {
    const allowListed = true;
    void allowListed;
  }

  const hits: ScanHit[] = [];
  const datasetIds = [...contents.matchAll(/["']datasetId["']\s*:\s*["']([^"']+)["']|datasetId\s*:\s*["']([^"']+)["']|datasetId\s*=\s*["']?([a-zA-Z][a-zA-Z0-9_-]*)/gi)].map((match) => match[1] ?? match[2] ?? match[3]);
  if (datasetIds.some((datasetId) => !datasetId?.startsWith("demo-") && !datasetId?.startsWith("demo_") && datasetId !== "demo-portfolio")) {
    hits.push({ file, reason: "non-demo dataset id" });
  }
  if (/\b(?:account|acct)[^\n]{0,40}\b(?:\d[ -]?){8,17}\d\b/i.test(contents)) {
    hits.push({ file, reason: "account-number-like pattern" });
  }
  if (/[^\s"'<>]+\.(?:csv|xlsx?|qfx|ofx)\b/i.test(contents)) {
    const filenames = contents.match(/[^\s"'<>]+\.(?:csv|xlsx?|qfx|ofx)\b/i);
    if (!filenames?.[0]?.includes("fixtures/demo")) {
      hits.push({ file, reason: "export filename" });
    }
  }
  if (
    /AKIA[0-9A-Z]{16}|-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----|(?:api[_-]?key|secret|password)\s*[:=]\s*["'][^"']{8,}["']/i.test(contents)
  ) {
    hits.push({ file, reason: "secret-like string" });
  }
  return hits;
}

async function collectFiles(directory: string): Promise<string[]> {
  const entries = await readdir(directory, { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries) {
    const fullPath = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      files.push(...await collectFiles(fullPath));
    } else if (entry.isFile() && /\.(?:js|cjs|mjs|json|html|css|txt|md|xml|yaml|yml)$/i.test(entry.name)) {
      files.push(fullPath);
    }
  }
  return files;
}

export async function scanArtifactDirectory(directory: string): Promise<ScanHit[]> {
  const hits: ScanHit[] = [];
  const files = await collectFiles(directory);
  for (const file of files) {
    const info = await stat(file);
    if (info.size > 10 * 1024 * 1024) continue;
    const buffer = await readFile(file);
    if (isBinary(buffer)) continue;
    hits.push(...findArtifactHits(file, buffer.toString("utf8")));
  }
  return hits;
}

async function main(): Promise<void> {
  const directory = process.argv[2] ?? ".next";
  try {
    const info = await stat(directory);
    if (!info.isDirectory()) throw new Error("not a directory");
  } catch {
    console.error(`Artifact scan refused: directory not found: ${directory}`);
    process.exitCode = 1;
    return;
  }

  const hits = await scanArtifactDirectory(directory);
  if (hits.length > 0) {
    for (const hit of hits) {
      console.error(`Artifact scan failed: ${hit.file}: ${hit.reason}`);
    }
    process.exitCode = 1;
    return;
  }
  console.log(`Artifact scan passed: ${directory} contains no blocked fingerprints.`);
}

void main();
