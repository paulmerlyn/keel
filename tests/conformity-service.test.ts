import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { openKeelDatabase } from "@/db/database";
import { classifyTicker, deterministicBucketFor } from "@/domain/conformity/classification";
import { createSnapshot, latestSnapshot, readSnapshot } from "@/domain/conformity/snapshot";
import { numbersVerified, templateExplanation, textNumbers } from "@/domain/conformity/explanation";

const tempDirectories: string[] = [];
const originalDatasetId = process.env.KEEL_DATASET_ID;

afterEach(async () => {
  await Promise.all(tempDirectories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })));
  if (originalDatasetId === undefined) delete process.env.KEEL_DATASET_ID;
  else process.env.KEEL_DATASET_ID = originalDatasetId;
});

async function makeRoot(): Promise<string> {
  const root = await mkdtemp(path.join(tmpdir(), "keel-conformity-"));
  tempDirectories.push(root);
  return root;
}

/** A real-source database with a dataset row and no positions. */
async function openEmptyDatabase() {
  process.env.KEEL_DATASET_ID = "test-portfolio";
  const database = await openKeelDatabase({ filename: ":memory:", dataSource: "real" });
  database.db
    .prepare(
      `INSERT OR IGNORE INTO datasets(dataset_id, source, dataset_version, display_name, created_at, retired_at)
       VALUES ('test-portfolio', 'real', '1', 'Test portfolio', ?, NULL)`,
    )
    .run(new Date().toISOString());
  return database;
}

describe("classification service", () => {
  it("classifies a money-market fund as cash by deterministic rule", () => {
    const decision = classifyTicker({ ticker: "CASHX", instrumentType: "money_market_fund" }, null);
    expect(decision.bucket).toBe("cash");
    expect(decision.method).toBe("deterministic_rule");
    expect(decision.queued).toBe(false);
  });

  it("classifies a bond fund as diversifiers by deterministic rule", () => {
    const decision = classifyTicker({ ticker: "BONDX", instrumentType: "bond_fund" }, null);
    expect(decision.bucket).toBe("diversifiers");
    expect(decision.method).toBe("deterministic_rule");
  });

  it("queues an operating company rather than guessing", () => {
    const decision = classifyTicker({ ticker: "ACME", instrumentType: "us_operating_company" }, null);
    expect(decision.bucket).toBe("unclassified");
    expect(decision.method).toBe("unclassified");
    expect(decision.queued).toBe(true);
    expect(decision.queueReason).toBe("ambiguous_instrument");
  });

  it("never guesses a bucket from an unknown instrument type", () => {
    expect(deterministicBucketFor(null)).toBeNull();
    expect(deterministicBucketFor("other")).toBeNull();
  });

  it("lets a user override win over the deterministic rule", () => {
    const decision = classifyTicker({ ticker: "CASHX", instrumentType: "money_market_fund" }, "diversifiers");
    expect(decision.bucket).toBe("diversifiers");
    expect(decision.method).toBe("user_override");
    expect(decision.queued).toBe(false);
  });
});

describe("snapshot creation", () => {
  it("creates a snapshot and returns a non-null snapshotId", async () => {
    const root = await makeRoot();
    const database = await openEmptyDatabase();

    const snapshot = await createSnapshot(database, { datasetId: "test-portfolio", root });
    expect(snapshot.snapshotId).toMatch(/^snap_/);
    expect(snapshot.score).toBeGreaterThanOrEqual(0);
    expect(snapshot.score).toBeLessThanOrEqual(100);
    expect(snapshot.provenance.source).toBe("real");

    const stored = readSnapshot(database, snapshot.snapshotId);
    expect(stored?.snapshotId).toBe(snapshot.snapshotId);
    database.close();
  });

  it("returns the latest snapshot", async () => {
    const root = await makeRoot();
    const database = await openEmptyDatabase();

    const first = await createSnapshot(database, { datasetId: "test-portfolio", root });
    const second = await createSnapshot(database, { datasetId: "test-portfolio", root });
    const latest = latestSnapshot(database, "test-portfolio");
    expect(latest?.snapshotId).toBe(second.snapshotId);
    expect(latest?.snapshotId).not.toBe(first.snapshotId);
    database.close();
  });

  it("records the skipped theme cap in the snapshot", async () => {
    const root = await makeRoot();
    const database = await openEmptyDatabase();

    const snapshot = await createSnapshot(database, { datasetId: "test-portfolio", root });
    expect(snapshot.skippedRules.some((rule) => rule.rule === "theme_cap")).toBe(true);
    database.close();
  });

  it("leaves drift empty on a first snapshot rather than fabricating it", async () => {
    const root = await makeRoot();
    const database = await openEmptyDatabase();

    const snapshot = await createSnapshot(database, { datasetId: "test-portfolio", root });
    expect(snapshot.drift).toEqual([]);
    database.close();
  });
});

describe("AI-2 number checker", () => {
  const facts = [
    { factId: "score", label: "Score", value: 88.9, unit: "score" as const },
    { factId: "total", label: "Total", value: 10_000_000, unit: "usd_cents" as const },
  ];

  it("accepts text whose numbers match supplied facts", () => {
    expect(numbersVerified("The score is 88.9 on a $100,000.00 portfolio.", facts)).toBe(true);
  });

  it("rejects text containing an invented number", () => {
    expect(numbersVerified("The score is 88.9 and the tail is 42.0%.", facts)).toBe(false);
  });

  it("extracts numbers from text", () => {
    expect(textNumbers("Score 88.9 and $100,000.00")).toEqual([88.9, 100000]);
  });

  it("produces template text that names the score and violations", () => {
    const text = templateExplanation({
      snapshotId: "snap_test",
      datasetId: "test-portfolio",
      importId: null,
      profileVersion: 1,
      policyVersion: 1,
      asOfAt: "2027-01-15T00:00:00.000Z",
      computedAt: "2027-01-15T00:00:00.000Z",
      compareToSnapshotId: null,
      score: 88.9,
      totalValueUsdCents: 10_000_000,
      buckets: [],
      violations: [
        {
          rule: "speculative_tail_cap",
          severity: "warn",
          distancePp: 2,
          pointsLost: 1.33,
          positions: ["TAIL"],
          message: "Speculative tail is 12% against a 10% cap.",
        },
      ],
      drift: [],
      skippedRules: [{ rule: "theme_cap", reason: "No theme tags are stored." }],
      provenance: { source: "demo", datasetId: "demo-portfolio", datasetVersion: "1" },
      createdAt: "2027-01-15T00:00:00.000Z",
    });
    expect(text).toContain("88.9");
    expect(text).toContain("Speculative tail");
    expect(text).toContain("No theme tags are stored.");
  });
});
