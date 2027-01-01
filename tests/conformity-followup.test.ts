import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { loadSeedConfig } from "@/config/loader";
import { openKeelDatabase } from "@/db/database";
import { evaluate, type EnginePosition } from "@/domain/conformity/engine";
import { classifyTicker, resolveInstrumentType } from "@/domain/conformity/classification";
import {
  INSTRUMENT_REGISTRY,
  lookupInstrument,
  registryInstrumentType,
} from "@/domain/conformity/instrument-registry";
import { applyInstrumentRegistry, createSnapshot } from "@/domain/conformity/snapshot";
import { commitImport, previewImport } from "@/domain/import/service";

const policy = await loadSeedConfig(process.cwd());
const tempDirectories: string[] = [];
const originalDatasetId = process.env.KEEL_DATASET_ID;

afterEach(async () => {
  await Promise.all(tempDirectories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })));
  if (originalDatasetId === undefined) delete process.env.KEEL_DATASET_ID;
  else process.env.KEEL_DATASET_ID = originalDatasetId;
});

function position(
  ticker: string,
  bucket: EnginePosition["bucket"],
  valueUsdCents: number,
  instrumentType = "us_operating_company",
): EnginePosition {
  return {
    ticker,
    accountId: "acct_test",
    marketValueUsdCents: valueUsdCents,
    bucket,
    instrumentType,
    themes: [],
  };
}

describe("instrument registry", () => {
  it("types well-known money-market, bond, and gold instruments", () => {
    expect(registryInstrumentType("VMFXX")).toBe("money_market_fund");
    expect(registryInstrumentType("BND")).toBe("bond_fund");
    expect(registryInstrumentType("GLD")).toBe("etf_gold");
  });

  it("types every gold ETF as etf_gold", () => {
    for (const symbol of ["GLDM", "GLD", "IAU", "SGOL", "AAAU"]) {
      expect(registryInstrumentType(symbol)).toBe("etf_gold");
    }
  });

  it("types sector and country equity ETFs as generic etf", () => {
    expect(registryInstrumentType("EWY")).toBe("etf");
    expect(registryInstrumentType("XAR")).toBe("etf");
  });

  it("gives EWY and XAR a diversifiers bucket hint", () => {
    expect(lookupInstrument("EWY")?.bucketHint).toBe("diversifiers");
    expect(lookupInstrument("XAR")?.bucketHint).toBe("diversifiers");
  });

  it("classifies a hinted ETF into diversifiers without queueing it", () => {
    for (const ticker of ["EWY", "XAR"]) {
      const decision = classifyTicker({ ticker, instrumentType: "etf" }, null);
      expect(decision.bucket).toBe("diversifiers");
      expect(decision.method).toBe("registry_hint");
      expect(decision.queued).toBe(false);
      // The evidence names the registry entry, so the audit trail shows why.
      expect(decision.evidence.some((item) => item.source === "instrument_registry")).toBe(true);
      expect(decision.evidence.some((item) => item.claim.includes(ticker))).toBe(true);
    }
  });

  it("still queues a generic ETF that has no hint", () => {
    // VTI is typed etf with no bucket hint, so it needs a bucket decision.
    const decision = classifyTicker({ ticker: "VTI", instrumentType: "etf" }, null);
    expect(decision.bucket).toBe("unclassified");
    expect(decision.method).toBe("unclassified");
    expect(decision.queued).toBe(true);
    expect(decision.queueReason).toBe("ambiguous_instrument");
  });

  it("lets an override beat the registry hint", () => {
    const decision = classifyTicker({ ticker: "EWY", instrumentType: "etf" }, "speculative_tail");
    expect(decision.bucket).toBe("speculative_tail");
    expect(decision.method).toBe("user_override");
    expect(decision.queued).toBe(false);
  });

  it("lets a deterministic rule beat the registry hint", () => {
    // GLD is typed etf_gold, so the deterministic rule fires before any hint.
    const decision = classifyTicker({ ticker: "GLD", instrumentType: "etf_gold" }, null);
    expect(decision.method).toBe("deterministic_rule");
  });

  it("files a gold ETF into diversifiers by deterministic rule", () => {
    const decision = classifyTicker({ ticker: "GLD", instrumentType: "etf_gold" }, null);
    expect(decision.bucket).toBe("diversifiers");
    expect(decision.method).toBe("deterministic_rule");
    expect(decision.queued).toBe(false);
  });

  it("exempts a gold ETF from the single-name cap", () => {
    const positions = [
      position("GLD", "diversifiers", 950_000, "etf_gold"),
      position("AAA", "fits_preference", 500_000),
      position("BBB", "fits_preference", 500_000),
      position("CCC", "fits_preference", 500_000),
      position("DDD", "fits_preference", 500_000),
      position("EEE", "fits_preference", 500_000),
      position("FFF", "fits_preference", 500_000),
      position("GGG", "fits_preference", 500_000),
      position("HHH", "fits_preference", 500_000),
      position("III", "quality_expensive", 500_000),
      position("JJJ", "quality_expensive", 500_000),
      position("KKK", "quality_expensive", 500_000),
      position("LLL", "quality_expensive", 500_000),
      position("MMM", "quality_expensive", 500_000),
      position("TAIL1", "speculative_tail", 350_000),
      position("TAIL2", "speculative_tail", 350_000),
      position("BOND1", "diversifiers", 400_000, "bond_fund"),
      position("BOND2", "diversifiers", 400_000, "bond_fund"),
      position("BOND3", "diversifiers", 400_000, "bond_fund"),
      position("CASH", "cash", 1_000_000, "money_market_fund"),
    ];
    const result = evaluate(positions, policy);
    const cap = result.violations.find(
      (violation) => violation.rule === "single_name_cap" && violation.positions.includes("GLD"),
    );
    expect(cap).toBeUndefined();
  });

  it("matches symbols case-insensitively", () => {
    expect(lookupInstrument("vmfxx")?.instrumentType).toBe("money_market_fund");
  });

  it("leaves unknown symbols unknown rather than guessing", () => {
    expect(registryInstrumentType("ZZZZ")).toBeNull();
    expect(registryInstrumentType("ACME")).toBeNull();
  });

  it("has no duplicate symbols", () => {
    const symbols = INSTRUMENT_REGISTRY.map((entry) => entry.symbol.toUpperCase());
    expect(new Set(symbols).size).toBe(symbols.length);
  });

  it("resolves a stored type before consulting the registry", () => {
    expect(resolveInstrumentType("VMFXX", "us_operating_company").instrumentType).toBe(
      "us_operating_company",
    );
    expect(resolveInstrumentType("VMFXX", "other").instrumentType).toBe("money_market_fund");
    expect(resolveInstrumentType("VMFXX", null).instrumentType).toBe("money_market_fund");
  });

  it("classifies a registry money-market fund as cash", () => {
    const decision = classifyTicker({ ticker: "VMFXX", instrumentType: "other" }, null);
    expect(decision.bucket).toBe("cash");
    expect(decision.method).toBe("deterministic_rule");
    expect(decision.evidence.some((item) => item.source === "instrument_registry")).toBe(true);
  });

  it("classifies a registry bond fund as diversifiers", () => {
    const decision = classifyTicker({ ticker: "BND", instrumentType: null }, null);
    expect(decision.bucket).toBe("diversifiers");
  });

  it("still queues an unknown symbol", () => {
    const decision = classifyTicker({ ticker: "ZZZZ", instrumentType: "other" }, null);
    expect(decision.bucket).toBe("unclassified");
    expect(decision.queued).toBe(true);
  });
});

describe("registry applied on conformity run", () => {
  it("types instruments imported before the registry existed", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "keel-registry-"));
    tempDirectories.push(root);
    process.env.KEEL_DATASET_ID = "test-portfolio";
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
        `INSERT OR IGNORE INTO instruments(ticker, name, instrument_type, cik, exchange, currency, themes_json, sector, created_at, updated_at)
         VALUES ('VMFXX', 'Example Money Market', 'other', NULL, NULL, 'USD', '[]', NULL, ?, ?)`,
      )
      .run(now, now);

    const updated = applyInstrumentRegistry(database);
    expect(updated).toBe(1);
    const row = database.db
      .prepare("SELECT instrument_type FROM instruments WHERE ticker = 'VMFXX'")
      .get() as { instrument_type: string };
    expect(row.instrument_type).toBe("money_market_fund");
    database.close();
  });

  it("leaves unknown instruments untouched", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "keel-registry-"));
    tempDirectories.push(root);
    process.env.KEEL_DATASET_ID = "test-portfolio";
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
        `INSERT OR IGNORE INTO instruments(ticker, name, instrument_type, cik, exchange, currency, themes_json, sector, created_at, updated_at)
         VALUES ('ZZZZ', 'Example Unknown', 'other', NULL, NULL, 'USD', '[]', NULL, ?, ?)`,
      )
      .run(now, now);

    expect(applyInstrumentRegistry(database)).toBe(0);
    const row = database.db
      .prepare("SELECT instrument_type FROM instruments WHERE ticker = 'ZZZZ'")
      .get() as { instrument_type: string };
    expect(row.instrument_type).toBe("other");
    database.close();
  });

  it("refines a generic etf to etf_gold and clears it from the review queue", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "keel-registry-"));
    tempDirectories.push(root);
    process.env.KEEL_DATASET_ID = "test-portfolio";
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
         VALUES ('imp_test', 'test-portfolio', 'committed', '2027-01-15', NULL, 'hash', NULL, 1, '[]', '{}', NULL, NULL, ?, ?, NULL)`,
      )
      .run(now, now);
    database.db
      .prepare(
        `INSERT OR IGNORE INTO accounts(account_id, dataset_id, label, account_type, source_ref_hash, created_at, retired_at)
         VALUES ('acct_test', 'test-portfolio', 'test_account', 'taxable', NULL, ?, NULL)`,
      )
      .run(now);
    // GLD was imported before the registry knew about gold ETFs, so it was
    // stored as a generic etf and left in the review queue.
    database.db
      .prepare(
        `INSERT OR IGNORE INTO instruments(ticker, name, instrument_type, cik, exchange, currency, themes_json, sector, created_at, updated_at)
         VALUES ('GLD', 'Example Gold Trust', 'etf', NULL, NULL, 'USD', '[]', NULL, ?, ?)`,
      )
      .run(now, now);
    database.db
      .prepare(
        `INSERT OR IGNORE INTO positions(position_id, import_id, dataset_id, account_id, ticker, as_of_date,
          shares, price_usd_microdollars, market_value_usd_cents, cost_basis_usd_cents, weight_pct, source_row_number, created_at)
         VALUES ('pos_GLD', 'imp_test', 'test-portfolio', 'acct_test', 'GLD', '2027-01-15', 10, NULL, 100000, NULL, 100, NULL, ?)`,
      )
      .run(now);
    database.db
      .prepare(
        `INSERT OR IGNORE INTO classification_review_queue(review_id, dataset_id, ticker, status, reason,
          current_bucket_id, ai_suggestion_bucket_id, confidence, auto_accept_threshold,
          evidence_json, counter_evidence_json, ai_call_id, created_at, resolved_at, resolved_by_override_id)
         VALUES ('rev_gld', 'test-portfolio', 'GLD', 'open', 'ambiguous_instrument', 'unclassified',
          NULL, NULL, 0.9, '[]', '[]', NULL, ?, NULL, NULL)`,
      )
      .run(now);

    await createSnapshot(database, { datasetId: "test-portfolio", root });

    const instrument = database.db
      .prepare("SELECT instrument_type FROM instruments WHERE ticker = 'GLD'")
      .get() as { instrument_type: string };
    expect(instrument.instrument_type).toBe("etf_gold");

    const open = database.db
      .prepare(
        "SELECT review_id FROM classification_review_queue WHERE dataset_id = 'test-portfolio' AND ticker = 'GLD' AND status = 'open'",
      )
      .all() as Array<{ review_id: string }>;
    expect(open).toHaveLength(0);
    database.close();
  });

  it("does not overwrite a specific stored instrument type", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "keel-registry-"));
    tempDirectories.push(root);
    process.env.KEEL_DATASET_ID = "test-portfolio";
    const database = await openKeelDatabase({ filename: ":memory:", dataSource: "real" });
    const now = new Date().toISOString();

    database.db
      .prepare(
        `INSERT OR IGNORE INTO datasets(dataset_id, source, dataset_version, display_name, created_at, retired_at)
         VALUES ('test-portfolio', 'real', '1', 'Test portfolio', ?, NULL)`,
      )
      .run(now);
    // A ticker the registry knows, but which Paul has already typed by hand.
    database.db
      .prepare(
        `INSERT OR IGNORE INTO instruments(ticker, name, instrument_type, cik, exchange, currency, themes_json, sector, created_at, updated_at)
         VALUES ('GLD', 'Example Gold Trust', 'us_operating_company', NULL, NULL, 'USD', '[]', NULL, ?, ?)`,
      )
      .run(now, now);

    expect(applyInstrumentRegistry(database)).toBe(0);
    const row = database.db
      .prepare("SELECT instrument_type FROM instruments WHERE ticker = 'GLD'")
      .get() as { instrument_type: string };
    expect(row.instrument_type).toBe("us_operating_company");
    database.close();
  });
});

describe("review queue population on conformity run", () => {
  it("queues every unclassified holding", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "keel-queue-"));
    tempDirectories.push(root);
    process.env.KEEL_DATASET_ID = "test-portfolio";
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
         VALUES ('imp_test', 'test-portfolio', 'committed', '2027-01-15', NULL, 'hash', NULL, 2, '[]', '{}', NULL, NULL, ?, ?, NULL)`,
      )
      .run(now, now);
    database.db
      .prepare(
        `INSERT OR IGNORE INTO accounts(account_id, dataset_id, label, account_type, source_ref_hash, created_at, retired_at)
         VALUES ('acct_test', 'test-portfolio', 'test_account', 'taxable', NULL, ?, NULL)`,
      )
      .run(now);
    for (const ticker of ["ZZZZ", "YYYY"]) {
      database.db
        .prepare(
          `INSERT OR IGNORE INTO instruments(ticker, name, instrument_type, cik, exchange, currency, themes_json, sector, created_at, updated_at)
           VALUES (?, 'Example Company', 'other', NULL, NULL, 'USD', '[]', NULL, ?, ?)`,
        )
        .run(ticker, now, now);
      database.db
        .prepare(
          `INSERT OR IGNORE INTO positions(position_id, import_id, dataset_id, account_id, ticker, as_of_date,
            shares, price_usd_microdollars, market_value_usd_cents, cost_basis_usd_cents, weight_pct, source_row_number, created_at)
           VALUES (?, 'imp_test', 'test-portfolio', 'acct_test', ?, '2027-01-15', 10, NULL, 100000, NULL, 50, NULL, ?)`,
        )
        .run(`pos_${ticker}`, ticker, now);
    }

    await createSnapshot(database, { datasetId: "test-portfolio", root });

    const queue = database.db
      .prepare("SELECT ticker FROM classification_review_queue WHERE dataset_id = 'test-portfolio' AND status = 'open' ORDER BY ticker")
      .all() as Array<{ ticker: string }>;
    expect(queue.map((row) => row.ticker)).toEqual(["YYYY", "ZZZZ"]);
    database.close();
  });
});

describe("registry bucket hint on a fresh import", () => {
  it("files EWY and XAR into diversifiers with no queue item", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "keel-hint-"));
    tempDirectories.push(root);
    process.env.KEEL_DATASET_ID = "test-portfolio";
    const database = await openKeelDatabase({ filename: ":memory:", dataSource: "real" });

    // A fresh import: the CSV carries no instrument type, so EWY and XAR
    // arrive type-unknown and only the registry can type them.
    const csv = [
      "Account Number,Investment Name,Symbol,Shares,Share Price,Total Value,",
      "DEMO-0001,Example Country ETF,EWY,100,100.0000,10000.00,",
      "DEMO-0001,Example Sector ETF,XAR,100,100.0000,10000.00,",
    ].join("\n");

    const preview = await previewImport(database, {
      csvText: csv,
      fileName: "demo-positions.csv",
      source: "real",
      salt: "test-salt",
      root,
    });
    const result = await commitImport(database, {
      importId: preview.importId,
      asOf: "2027-01-15",
      accountMappings: preview.accounts.map((account) => ({
        accountRef: account.accountRef,
        label: "demo_account_1",
        accountType: "taxable",
      })),
      salt: "test-salt",
      root,
    });

    expect(result.classificationsQueued).toEqual([]);

    const open = database.db
      .prepare(
        "SELECT ticker FROM classification_review_queue WHERE dataset_id = 'test-portfolio' AND status = 'open'",
      )
      .all() as Array<{ ticker: string }>;
    expect(open).toEqual([]);

    const rows = database.db
      .prepare(
        `SELECT ticker, bucket_id, method FROM classifications
         WHERE dataset_id = 'test-portfolio' AND effective_to IS NULL ORDER BY ticker`,
      )
      .all() as Array<{ ticker: string; bucket_id: string; method: string }>;
    expect(rows).toEqual([
      { ticker: "EWY", bucket_id: "diversifiers", method: "registry_hint" },
      { ticker: "XAR", bucket_id: "diversifiers", method: "registry_hint" },
    ]);
    database.close();
  });
});

describe("snapshot as-of date", () => {
  it("uses the import's as-of date, not the run timestamp", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "keel-asof-"));
    tempDirectories.push(root);
    process.env.KEEL_DATASET_ID = "test-portfolio";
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
         VALUES ('imp_test', 'test-portfolio', 'committed', '2027-01-15', NULL, 'hash', NULL, 1, '[]', '{}', NULL, NULL, ?, ?, NULL)`,
      )
      .run(now, now);
    database.db
      .prepare(
        `INSERT OR IGNORE INTO accounts(account_id, dataset_id, label, account_type, source_ref_hash, created_at, retired_at)
         VALUES ('acct_test', 'test-portfolio', 'test_account', 'taxable', NULL, ?, NULL)`,
      )
      .run(now);
    database.db
      .prepare(
        `INSERT OR IGNORE INTO instruments(ticker, name, instrument_type, cik, exchange, currency, themes_json, sector, created_at, updated_at)
         VALUES ('VMFXX', 'Example Money Market', 'money_market_fund', NULL, NULL, 'USD', '[]', NULL, ?, ?)`,
      )
      .run(now, now);
    database.db
      .prepare(
        `INSERT OR IGNORE INTO positions(position_id, import_id, dataset_id, account_id, ticker, as_of_date,
          shares, price_usd_microdollars, market_value_usd_cents, cost_basis_usd_cents, weight_pct, source_row_number, created_at)
         VALUES ('pos_VMFXX', 'imp_test', 'test-portfolio', 'acct_test', 'VMFXX', '2027-01-15', 10, NULL, 100000, NULL, 100, NULL, ?)`,
      )
      .run(now);

    // An evening run in a western timezone must not roll the displayed date
    // forward to the next day.
    const snapshot = await createSnapshot(database, {
      datasetId: "test-portfolio",
      root,
      now: "2027-01-15T23:30:00.000Z",
    });

    expect(snapshot.asOfAt).toBe("2027-01-15");
    expect(snapshot.computedAt).toBe("2027-01-15T23:30:00.000Z");
    database.close();
  });

  it("falls back to the run timestamp when no import has an as-of date", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "keel-asof-"));
    tempDirectories.push(root);
    process.env.KEEL_DATASET_ID = "test-portfolio";
    const database = await openKeelDatabase({ filename: ":memory:", dataSource: "real" });
    const now = new Date().toISOString();

    database.db
      .prepare(
        `INSERT OR IGNORE INTO datasets(dataset_id, source, dataset_version, display_name, created_at, retired_at)
         VALUES ('test-portfolio', 'real', '1', 'Test portfolio', ?, NULL)`,
      )
      .run(now);

    const snapshot = await createSnapshot(database, {
      datasetId: "test-portfolio",
      root,
      now: "2027-01-15T23:30:00.000Z",
    });

    expect(snapshot.asOfAt).toBe("2027-01-15T23:30:00.000Z");
    database.close();
  });
});

describe("minimum meaningful position", () => {
  it("aggregates the same company across accounts", () => {
    const positions = [
      position("TINY", "fits_preference", 20_000),
      { ...position("TINY", "fits_preference", 20_000), accountId: "acct_other" },
      position("AAA", "fits_preference", 4_000_000),
      position("BBB", "quality_expensive", 2_700_000),
      position("TAIL", "speculative_tail", 700_000),
      position("BOND", "diversifiers", 1_600_000, "bond_fund"),
      position("CASH", "cash", 1_000_000, "money_market_fund"),
    ];
    const result = evaluate(positions, policy);
    const tiny = result.violations.find(
      (violation) => violation.rule === "min_meaningful_position" && violation.positions.includes("TINY"),
    );
    // 40,000 cents of 10,000,000 is 0.4%, below the 0.5% minimum.
    expect(tiny).toBeDefined();
    expect(tiny?.weightPct).toBeCloseTo(0.4, 1);
  });

  it("exempts cash and money-market holdings", () => {
    const positions = [
      position("CASH", "cash", 10_000, "money_market_fund"),
      position("AAA", "fits_preference", 4_000_000),
      position("BBB", "quality_expensive", 2_700_000),
      position("TAIL", "speculative_tail", 700_000),
      position("BOND", "diversifiers", 1_600_000, "bond_fund"),
    ];
    const result = evaluate(positions, policy);
    const cash = result.violations.find(
      (violation) => violation.rule === "min_meaningful_position" && violation.positions.includes("CASH"),
    );
    expect(cash).toBeUndefined();
  });
});

describe("signed band distance", () => {
  it("is positive when the bucket is below its minimum", () => {
    const positions = [
      position("AAA", "fits_preference", 1_000_000),
      position("BBB", "quality_expensive", 2_700_000),
      position("TAIL", "speculative_tail", 700_000),
      position("BOND", "diversifiers", 4_600_000, "bond_fund"),
      position("CASH", "cash", 1_000_000, "money_market_fund"),
    ];
    const result = evaluate(positions, policy);
    const fits = result.buckets.find((bucket) => bucket.bucket === "fits_preference");
    expect(fits?.status).toBe("below_min");
    expect(fits?.distanceToBandUsdCents).toBeGreaterThan(0);
  });

  it("is negative when the bucket is above its maximum", () => {
    const positions = [
      position("AAA", "fits_preference", 5_000_000),
      position("BBB", "quality_expensive", 2_700_000),
      position("TAIL", "speculative_tail", 700_000),
      position("BOND", "diversifiers", 1_600_000, "bond_fund"),
    ];
    const result = evaluate(positions, policy);
    const fits = result.buckets.find((bucket) => bucket.bucket === "fits_preference");
    expect(fits?.status).toBe("above_max");
    expect(fits?.distanceToBandUsdCents).toBeLessThan(0);
  });
});

describe("bucket-band violations name positions", () => {
  it("lists the largest positions in the bucket", () => {
    const positions = [
      position("AAA", "fits_preference", 1_000_000),
      position("BBB", "quality_expensive", 2_700_000),
      position("TAIL", "speculative_tail", 700_000),
      position("BOND", "diversifiers", 4_600_000, "bond_fund"),
      position("CASH", "cash", 1_000_000, "money_market_fund"),
    ];
    const result = evaluate(positions, policy);
    const fits = result.violations.find((violation) => violation.rule === "fits_preference_band");
    expect(fits?.positions).toEqual(["AAA"]);
  });
});
