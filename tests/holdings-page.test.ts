import { mkdtemp, rm, writeFile, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { openKeelDatabase } from "@/db/database";
import { holdingsForDataset } from "@/domain/conformity/holdings";
import { readLatestEvalInspection, type InspectionGate } from "@/domain/conformity/eval-inspection";

const tempDirectories: string[] = [];

afterEach(async () => {
  await Promise.all(
    tempDirectories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })),
  );
});

async function seedHoldings() {
  const database = await openKeelDatabase({ filename: ":memory:", dataSource: "real" });
  const now = new Date().toISOString();
  database.db
    .prepare(
      `INSERT OR IGNORE INTO datasets(dataset_id, source, dataset_version, display_name, created_at, retired_at)
       VALUES ('test-portfolio', 'real', '1', 'Test portfolio', ?, NULL)`,
    )
    .run(now);
  database.db
    .prepare(
      `INSERT OR IGNORE INTO imports(import_id, dataset_id, status, as_of_date, file_name_local, file_sha256,
        raw_file_path_local, row_count, warnings_json, diff_json, idempotency_key, request_hash, created_at, committed_at, snapshot_id)
       VALUES ('imp_test', 'test-portfolio', 'committed', '2027-01-15', NULL, 'hash', NULL, 3, '[]', '{}', NULL, NULL, ?, ?, NULL)`,
    )
    .run(now, now);
  for (const accountId of ["acct_a", "acct_b"]) {
    database.db
      .prepare(
        `INSERT OR IGNORE INTO accounts(account_id, dataset_id, label, account_type, source_ref_hash, created_at, retired_at)
         VALUES (?, 'test-portfolio', ?, 'taxable', NULL, ?, NULL)`,
      )
      .run(accountId, accountId, now);
  }

  const holdings: Array<{ ticker: string; name: string; account: string; value: number; type: string }> = [
    { ticker: "BIGCO", name: "Example Big Company", account: "acct_a", value: 600_000, type: "us_operating_company" },
    { ticker: "BIGCO", name: "Example Big Company", account: "acct_b", value: 400_000, type: "us_operating_company" },
    { ticker: "CASHX", name: "Example Money Market", account: "acct_a", value: 100_000, type: "money_market_fund" },
  ];

  for (const holding of holdings) {
    database.db
      .prepare(
        `INSERT OR IGNORE INTO instruments(ticker, name, instrument_type, cik, exchange, currency, themes_json, sector, created_at, updated_at)
         VALUES (?, ?, ?, NULL, NULL, 'USD', '[]', NULL, ?, ?)`,
      )
      .run(holding.ticker, holding.name, holding.type, now, now);
    database.db
      .prepare(
        `INSERT OR IGNORE INTO positions(position_id, import_id, dataset_id, account_id, ticker, as_of_date,
          shares, price_usd_microdollars, market_value_usd_cents, cost_basis_usd_cents, weight_pct, source_row_number, created_at)
         VALUES (?, 'imp_test', 'test-portfolio', ?, ?, '2027-01-15', 10, NULL, ?, NULL, 50, NULL, ?)`,
      )
      .run(`pos_${holding.ticker}_${holding.account}`, holding.account, holding.ticker, holding.value, now);
  }
  return database;
}

describe("holdings view data", () => {
  it("aggregates a ticker across accounts and sorts largest first", async () => {
    const database = await seedHoldings();
    const rows = holdingsForDataset(database, "test-portfolio");

    expect(rows.map((row) => row.ticker)).toEqual(["BIGCO", "CASHX"]);
    expect(rows[0]!.valueUsdCents).toBe(1_000_000);
    expect(rows[0]!.weightPct).toBeCloseTo((1_000_000 / 1_100_000) * 100, 5);
    database.close();
  });

  it("takes bucket and method from the classification pipeline", async () => {
    const database = await seedHoldings();
    const rows = holdingsForDataset(database, "test-portfolio");

    const cash = rows.find((row) => row.ticker === "CASHX");
    expect(cash?.bucket).toBe("cash");
    expect(cash?.method).toBe("deterministic_rule");

    const bigco = rows.find((row) => row.ticker === "BIGCO");
    expect(bigco?.bucket).toBe("unclassified");
    expect(bigco?.needsDecision).toBe(true);
    database.close();
  });

  it("reports fundamentals status per holding", async () => {
    const database = await seedHoldings();
    const rows = holdingsForDataset(database, "test-portfolio");
    expect(rows.every((row) => row.fundamentalsStatus.length > 0)).toBe(true);
    expect(rows[0]!.fundamentalsStatus).toMatch(/No fundamentals cached/);
    database.close();
  });
});

describe("local eval inspection", () => {
  const LOCAL_REAL: InspectionGate = {
    deployment: "local",
    dataSource: "real",
    datasetId: "local-portfolio",
  };

  async function writeReport(root: string, name: string, report: unknown) {
    await mkdir(path.join(root, "eval-local"), { recursive: true });
    await writeFile(path.join(root, "eval-local", name), JSON.stringify(report), "utf8");
  }

  it("returns null when no local eval report exists", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "keel-inspect-"));
    tempDirectories.push(root);
    expect(await readLatestEvalInspection(LOCAL_REAL, root)).toBeNull();
  });

  it("reads rejected outputs and disagreements from the latest report", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "keel-inspect-"));
    tempDirectories.push(root);
    await writeReport(root, "ai1-local-2027-01-15.json", {
      generatedAt: "2027-01-15T00:00:00.000Z",
      model: "qwen3.5:9b",
      datasetId: "local-portfolio",
      disagreements: [
        {
          ticker: "DEMO",
          paulLabel: "fits_preference",
          aiBucket: "speculative_tail",
          confidence: 0.52,
          suppliedFacts: [{ factId: "fact_net_income_ttm", value: 2_000_000_000, unit: "usd" }],
          reason: null,
        },
      ],
      rejections: [
        {
          ticker: "DEMO2",
          paulLabel: "quality_expensive",
          modelBucket: "fits_preference",
          confidence: 0.8,
          offendingTokens: ["42"],
          offendingTexts: ["Trades at 42 times earnings."],
          suppliedFacts: [{ factId: "fact_trailing_pe", value: 18.5, unit: "ratio" }],
          reason: "The model used a number that was not computed from the supplied facts.",
        },
      ],
    });

    const inspection = await readLatestEvalInspection(LOCAL_REAL, root);
    expect(inspection?.entries).toHaveLength(2);
    const rejected = inspection?.entries.find((entry) => entry.outcome === "rejected");
    expect(rejected?.offendingTokens).toEqual(["42"]);
    expect(rejected?.aiBucket).toBe("fits_preference");
    expect(rejected?.suppliedFacts).toHaveLength(1);
    const wrong = inspection?.entries.find((entry) => entry.outcome === "wrong_bucket");
    expect(wrong?.paulLabel).toBe("fits_preference");
    // Supplied facts are carried for disagreements too, not only rejections.
    expect(wrong?.suppliedFacts[0]?.factId).toBe("fact_net_income_ttm");
  });

  it("suppresses inspection in demo mode even when a report exists", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "keel-inspect-"));
    tempDirectories.push(root);
    await writeReport(root, "ai1-local-2027-01-15.json", {
      generatedAt: "2027-01-15T00:00:00.000Z",
      model: "qwen3.5:9b",
      datasetId: "demo-portfolio",
      disagreements: [],
      rejections: [],
    });

    const demo = await readLatestEvalInspection(
      { deployment: "local", dataSource: "demo", datasetId: "demo-portfolio" },
      root,
    );
    expect(demo).toBeNull();
  });

  it("suppresses inspection in a non-local deployment", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "keel-inspect-"));
    tempDirectories.push(root);
    await writeReport(root, "ai1-local-2027-01-15.json", {
      generatedAt: "2027-01-15T00:00:00.000Z",
      model: "qwen3.5:9b",
      datasetId: "local-portfolio",
      disagreements: [],
      rejections: [],
    });

    const nonLocal = await readLatestEvalInspection(
      { deployment: "non_local", dataSource: "demo", datasetId: "local-portfolio" },
      root,
    );
    expect(nonLocal).toBeNull();
  });

  it("ignores a report for a different dataset", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "keel-inspect-"));
    tempDirectories.push(root);
    await writeReport(root, "ai1-local-2027-01-15.json", {
      generatedAt: "2027-01-15T00:00:00.000Z",
      model: "qwen3.5:9b",
      datasetId: "other-portfolio",
      disagreements: [
        { ticker: "DEMO", paulLabel: "fits_preference", aiBucket: "cash", confidence: 0.5, reason: null },
      ],
      rejections: [],
    });

    expect(await readLatestEvalInspection(LOCAL_REAL, root)).toBeNull();
  });

  it("skips an older report with no dataset ID and uses a matching newer one", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "keel-inspect-"));
    tempDirectories.push(root);
    // Older report, written before dataset IDs were recorded.
    await writeReport(root, "ai1-local-2027-01-01.json", {
      generatedAt: "2027-01-01T00:00:00.000Z",
      model: "qwen3.5:9b",
      disagreements: [
        { ticker: "OLD", paulLabel: "fits_preference", aiBucket: "cash", confidence: 0.5, reason: null },
      ],
      rejections: [],
    });
    await writeReport(root, "ai1-local-2027-01-15.json", {
      generatedAt: "2027-01-15T00:00:00.000Z",
      model: "qwen3.5:9b",
      datasetId: "local-portfolio",
      disagreements: [
        { ticker: "NEW", paulLabel: "fits_preference", aiBucket: "cash", confidence: 0.5, reason: null },
      ],
      rejections: [],
    });

    const inspection = await readLatestEvalInspection(LOCAL_REAL, root);
    expect(inspection?.entries.map((entry) => entry.ticker)).toEqual(["NEW"]);
  });

  it("returns null when only an unattributable report exists", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "keel-inspect-"));
    tempDirectories.push(root);
    await writeReport(root, "ai1-local-2027-01-01.json", {
      generatedAt: "2027-01-01T00:00:00.000Z",
      model: "qwen3.5:9b",
      disagreements: [
        { ticker: "OLD", paulLabel: "fits_preference", aiBucket: "cash", confidence: 0.5, reason: null },
      ],
      rejections: [],
    });

    expect(await readLatestEvalInspection(LOCAL_REAL, root)).toBeNull();
  });
});
