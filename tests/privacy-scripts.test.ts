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

  it("allows the tracked example env file and synthetic fixture", () => {
    expect(findPrecommitRejections(".env.example", "KEEL_DEPLOYMENT=local")).toEqual([]);
    expect(
      findPrecommitRejections("fixtures/demo/demo-positions.csv", "Account Number,Investment Name"),
    ).toEqual([]);
  });

  it("still refuses a real env file and a real export", () => {
    expect(findPrecommitRejections(".env", "KEEL_DEPLOYMENT=local").map((hit) => hit.reason)).toContain(
      "protected local-data path",
    );
    expect(
      findPrecommitRejections("exports/positions.csv", "Account Number").map((hit) => hit.reason),
    ).toContain("protected local-data path");
  });

  it("still refuses a real export filename mentioned in documentation", () => {
    expect(
      findPrecommitRejections("docs/example.md", "See my-export.csv for details.").map((hit) => hit.reason),
    ).toContain("export filename");
  });

  it("does not treat ignore globs or the synthetic fixture path as export filenames", () => {
    expect(findPrecommitRejections(".gitignore", "*.csv\n!fixtures/**/*.csv")).toEqual([]);
    expect(
      findPrecommitRejections("docs/example.md", "Demo mode imports only fixtures/demo/demo-positions.csv."),
    ).toEqual([]);
  });

  it("rejects an unquoted real-looking salt value in .env.example", () => {
    const contents = [
      "KEEL_DEPLOYMENT=local",
      "KEEL_DATA_SOURCE=demo",
      "KEEL_ACCOUNT_SALT=9f2c1a7b4e8d3f6a0b5c2d9e1f4a7b3c",
    ].join("\n");
    expect(findPrecommitRejections(".env.example", contents).map((hit) => hit.reason)).toContain(
      "secret-like pattern",
    );
  });

  it("rejects generic sensitive assignments with real values", () => {
    for (const line of [
      "MY_SALT=abc123def456",
      "APP_SECRET=s3cr3tvalue",
      "GITHUB_TOKEN=ghp_abcdef123456",
      "DB_PASSWORD=hunter2hunter2",
    ]) {
      expect(findPrecommitRejections("docs/example.md", line).map((hit) => hit.reason)).toContain(
        "secret-like pattern",
      );
    }
  });

  it("allows the current commented-out .env.example", () => {
    const contents = [
      "# Dummy-safe local configuration for development.",
      "KEEL_DEPLOYMENT=local",
      "KEEL_DATA_SOURCE=demo",
      "# KEEL_ACCOUNT_SALT=replace-with-your-own-local-salt",
      "# KEEL_DATASET_ID=replace-with-your-local-dataset-id",
    ].join("\n");
    expect(findPrecommitRejections(".env.example", contents)).toEqual([]);
  });

  it("allows empty assignments and placeholder values", () => {
    expect(findPrecommitRejections(".env.example", "KEEL_ACCOUNT_SALT=")).toEqual([]);
    expect(findPrecommitRejections(".env.example", "KEEL_ACCOUNT_SALT=replace-with-your-own-local-salt")).toEqual([]);
    expect(findPrecommitRejections(".env.example", "KEEL_ACCOUNT_SALT=changeme")).toEqual([]);
  });
});
