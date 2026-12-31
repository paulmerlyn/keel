import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { afterEach, describe, expect, it } from "vitest";
import { checkDeployment } from "../scripts/guardrails/check-deployment";
import { findArtifactHits, scanArtifactDirectory } from "../scripts/guardrails/artifact-scan";
import { findPrecommitRejections } from "../scripts/guardrails/precommit";

const tempDirectories: string[] = [];
afterEach(async () => {
  await Promise.all(tempDirectories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })));
});

describe("deployment build gate", () => {
  it("passes clean demo configuration", () => {
    expect(checkDeployment({ KEEL_DEPLOYMENT: "non_local", KEEL_DATA_SOURCE: "demo" }).ok).toBe(true);
  });

  it("returns failure for non_local plus real", () => {
    expect(checkDeployment({ KEEL_DEPLOYMENT: "non_local", KEEL_DATA_SOURCE: "real" }).ok).toBe(false);
  });

  it("returns failure for missing or invalid values", () => {
    expect(checkDeployment({}).ok).toBe(false);
    expect(checkDeployment({ KEEL_DEPLOYMENT: "unknown", KEEL_DATA_SOURCE: "demo" }).ok).toBe(false);
  });

  it("uses a nonzero process exit for the simulated non_local plus real case", () => {
    const result = spawnSync(
      "npx",
      ["tsx", "scripts/guardrails/check-deployment.ts"],
      {
        cwd: process.cwd(),
        encoding: "utf8",
        env: {
          ...process.env,
          KEEL_DEPLOYMENT: "non_local",
          KEEL_DATA_SOURCE: "real",
        },
      },
    );
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain("demo data only");
  });
});

describe("artifact scan", () => {
  it("allows synthetic demo markers", () => {
    expect(findArtifactHits("demo.txt", "demo-portfolio Example Company A")).toEqual([]);
  });

  it("finds synthetic canary hits without exposing matched values", () => {
    expect(findArtifactHits("canary.txt", "datasetId=production-portfolio").map((hit) => hit.reason)).toContain("non-demo dataset id");
    expect(findArtifactHits("canary.txt", "Account " + "123456789012345").map((hit) => hit.reason)).toContain("account-number-like pattern");
    expect(findArtifactHits("canary.txt", "real" + "-export.csv").map((hit) => hit.reason)).toContain("export filename");
    expect(findArtifactHits("canary.txt", "AKIA" + "ABCDEFGHIJKLMNOP").map((hit) => hit.reason)).toContain("secret-like string");
  });

  it("scans a clean temporary directory and rejects a canary directory", async () => {
    const cleanDirectory = await mkdtemp(path.join(tmpdir(), "keel-clean-"));
    tempDirectories.push(cleanDirectory);
    await writeFile(path.join(cleanDirectory, "clean.txt"), "demo-portfolio Example Demo Portfolio");
    expect(await scanArtifactDirectory(cleanDirectory)).toEqual([]);

    const dirtyDirectory = await mkdtemp(path.join(tmpdir(), "keel-dirty-"));
    tempDirectories.push(dirtyDirectory);
    await writeFile(path.join(dirtyDirectory, "dirty.txt"), "real" + "-export.csv");
    expect(await scanArtifactDirectory(dirtyDirectory)).not.toHaveLength(0);
  });
});

describe("pre-commit guardrail", () => {
  it("rejects protected local-data paths", () => {
    expect(findPrecommitRejections("backups/example.bak", "demo").map((hit) => hit.reason)).toContain("protected local-data path");
  });

  it("rejects secret-like and account canaries", () => {
    expect(findPrecommitRejections("docs/example.md", "AKIA" + "ABCDEFGHIJKLMNOP").map((hit) => hit.reason)).toContain("secret-like pattern");
    expect(findPrecommitRejections("docs/example.md", "Account " + "123456789012345").map((hit) => hit.reason)).toContain("account-number-like pattern");
  });

  it("allows ordinary synthetic documentation", () => {
    expect(findPrecommitRejections("docs/example.md", "Example Company A; round demo numbers only.")).toEqual([]);
  });
});
