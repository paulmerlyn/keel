import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { loadSeedConfig } from "@/config/loader";
import { openKeelDatabase } from "@/db/database";
import { forcedReviewReason, runAi1Pipeline, tickersNeedingAi1 } from "@/domain/conformity/ai1-pipeline";
import { createSnapshot } from "@/domain/conformity/snapshot";
import { demoCompanyFacts } from "@/domain/fundamentals/demo";
import type { ComputedFact } from "@/domain/fundamentals/facts";

const policy = await loadSeedConfig(process.cwd());
const tempDirectories: string[] = [];
const originalDatasetId = process.env.KEEL_DATASET_ID;

afterEach(async () => {
  await Promise.all(tempDirectories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })));
  if (originalDatasetId === undefined) delete process.env.KEEL_DATASET_ID;
  else process.env.KEEL_DATASET_ID = originalDatasetId;
});

const FACTS: ComputedFact[] = [
  {
    factId: "fact_net_income_ttm",
    label: "net income",
    value: 2_000_000_000,
    unit: "usd",
    period: "2027-01-15",
    source: "SEC accession 0000000000-00-000001",
    dataGap: false,
  },
  {
    factId: "fact_trailing_pe",
    label: "trailing P/E",
    value: 18,
    unit: "ratio",
    period: "2027-01-15",
    source: "price as of 2027-01-15",
    dataGap: false,
  },
];

const BASE_FORCING = {
  confidence: 0.9,
  autoAcceptConfidence: 0.65,
  fitsPreferenceMaxPe: 25,
  peMarginPct: 10,
  staleFundamentals: false,
  stalePrice: false,
  isForeignFiler: false,
  modelRequestedReview: false,
};

describe("deterministic review forcing", () => {
  it("accepts a confident result with fresh facts", () => {
    expect(forcedReviewReason(FACTS, BASE_FORCING)).toBeNull();
  });

  it("forces review on a data gap", () => {
    const gapped = [...FACTS, { ...FACTS[0]!, factId: "fact_cash", value: null, dataGap: true }];
    expect(forcedReviewReason(gapped, BASE_FORCING)).toBe("data_gap");
  });

  it("forces review on stale fundamentals or price", () => {
    expect(forcedReviewReason(FACTS, { ...BASE_FORCING, staleFundamentals: true })).toBe("stale_data");
    expect(forcedReviewReason(FACTS, { ...BASE_FORCING, stalePrice: true })).toBe("stale_data");
  });

  it("forces review when the P/E is within the margin of the ceiling", () => {
    const nearCeiling = [
      FACTS[0]!,
      { ...FACTS[1]!, value: 24 },
    ];
    expect(forcedReviewReason(nearCeiling, BASE_FORCING)).toBe("pe_near_ceiling");
  });

  it("changes forcing behaviour when the margin parameter changes", () => {
    // P/E 22 against a ceiling of 25: outside a 10% margin (22.5), inside a 20% one (20).
    const facts = [FACTS[0]!, { ...FACTS[1]!, value: 22 }];
    expect(forcedReviewReason(facts, { ...BASE_FORCING, peMarginPct: 10 })).toBeNull();
    expect(forcedReviewReason(facts, { ...BASE_FORCING, peMarginPct: 20 })).toBe("pe_near_ceiling");
  });

  it("never forces review on the P/E when the margin is zero", () => {
    const facts = [FACTS[0]!, { ...FACTS[1]!, value: 24.9 }];
    expect(forcedReviewReason(facts, { ...BASE_FORCING, peMarginPct: 0 })).toBeNull();
  });

  it("forces review on negative earnings", () => {
    const negative = [{ ...FACTS[0]!, value: -500_000_000 }, FACTS[1]!];
    expect(forcedReviewReason(negative, BASE_FORCING)).toBe("negative_earnings");
  });

  it("forces review on a foreign filer", () => {
    expect(forcedReviewReason(FACTS, { ...BASE_FORCING, isForeignFiler: true })).toBe("foreign_filer");
  });

  it("forces review when confidence is below the auto-accept threshold", () => {
    expect(forcedReviewReason(FACTS, { ...BASE_FORCING, confidence: 0.4 })).toBe("low_confidence");
  });

  it("forces review when the model asks for a human decision", () => {
    expect(forcedReviewReason(FACTS, { ...BASE_FORCING, modelRequestedReview: true })).toBe(
      "model_requested_review",
    );
  });
});

async function seedOperatingCompany() {
  const root = await mkdtemp(path.join(tmpdir(), "keel-ai1-"));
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
       VALUES ('DEMO', 'Example Company', 'us_operating_company', NULL, NULL, 'USD', '[]', NULL, ?, ?)`,
    )
    .run(now, now);
  database.db
    .prepare(
      `INSERT OR IGNORE INTO positions(position_id, import_id, dataset_id, account_id, ticker, as_of_date,
        shares, price_usd_microdollars, market_value_usd_cents, cost_basis_usd_cents, weight_pct, source_row_number, created_at)
       VALUES ('pos_DEMO', 'imp_test', 'test-portfolio', 'acct_test', 'DEMO', '2027-01-15', 10, 72000000, 100000, NULL, 100, NULL, ?)`,
    )
    .run(now);

  // Synthetic fundamentals, shaped like companyfacts XBRL.
  database.db
    .prepare(
      `INSERT INTO fundamentals(ticker, cik, source, form_type, period_end, is_foreign_filer,
        sic_code, sic_description, payload_json, fetched_at, created_at)
       VALUES ('DEMO', '0000000000', 'demo', '10-K', '2027-01-15', 0, ?, ?, ?, ?, ?)`,
    )
    .run(
      7372,
      "Example Software Services",
      JSON.stringify(
        demoCompanyFacts(
          {
            netIncome: 2_000_000_000,
            operatingCashFlow: 2_400_000_000,
            revenue: 12_000_000_000,
            dilutedEps: 4,
            totalDebt: 3_000_000_000,
            cash: 5_000_000_000,
            sicCode: 7372,
            sicDescription: "Example Software Services",
          },
          "2027-01-15",
        ),
      ),
      now,
      now,
    );

  return { database, root, now };
}

describe("AI-1 pipeline placement", () => {
  it("runs AI-1 only for holdings that reach its stage", async () => {
    const { database } = await seedOperatingCompany();
    const needing = tickersNeedingAi1(database, "test-portfolio");
    expect(needing.map((entry) => entry.ticker)).toEqual(["DEMO"]);
    database.close();
  });

  it("does not run AI-1 for a holding with a deterministic rule", async () => {
    const { database } = await seedOperatingCompany();
    database.db
      .prepare("UPDATE instruments SET instrument_type = 'money_market_fund' WHERE ticker = 'DEMO'")
      .run();
    expect(tickersNeedingAi1(database, "test-portfolio")).toEqual([]);
    database.close();
  });

  it("does not run AI-1 for a holding Paul has overridden", async () => {
    const { database, now } = await seedOperatingCompany();
    database.db
      .prepare(
        `INSERT INTO classification_overrides(
          override_id, dataset_id, ticker, bucket_id, reason, previous_bucket_id,
          previous_ai_bucket_id, previous_ai_confidence, remember_as_eval_label,
          effective_from, expires_at, superseded_at, created_at
        ) VALUES ('ovr_demo', 'test-portfolio', 'DEMO', 'quality_expensive', 'test', NULL,
          NULL, NULL, 1, ?, NULL, NULL, ?)`,
      )
      .run(now, now);
    expect(tickersNeedingAi1(database, "test-portfolio")).toEqual([]);
    database.close();
  });

  it("queues a holding with no cached fundamentals as a data gap", async () => {
    const { database, root, now } = await seedOperatingCompany();
    database.db.prepare("DELETE FROM fundamentals WHERE ticker = 'DEMO'").run();

    const outcomes = await runAi1Pipeline(database, {
      datasetId: "test-portfolio",
      policy,
      root,
      now,
      skipModel: true,
    });
    expect(outcomes).toHaveLength(1);
    expect(outcomes[0]!.reviewReason).toBe("data_gap");
    expect(outcomes[0]!.method).toBe("unclassified");
    database.close();
  });

  it("degrades to the queue when the model is unavailable", async () => {
    const { database, root, now } = await seedOperatingCompany();
    const outcomes = await runAi1Pipeline(database, {
      datasetId: "test-portfolio",
      policy,
      root,
      now,
      fetchImpl: (async () => {
        throw new Error("ECONNREFUSED");
      }) as unknown as typeof fetch,
    });
    expect(outcomes[0]!.reviewReason).toBe("ai_unavailable");
    expect(outcomes[0]!.method).toBe("unclassified");
    database.close();
  });

  it("auto-accepts a confident AI-1 result and stores method ai", async () => {
    const { database, now } = await seedOperatingCompany();
    const output = {
      bucket: "fits_preference",
      confidence: 0.9,
      evidence: [{ claim: "Net income is positive.", factIds: ["fact_net_income_ttm"] }],
      counterEvidence: [],
      needsReview: false,
      rationale: "Durable earnings at a reasonable multiple.",
    };
    const outcomes = await runAi1Pipeline(database, {
      datasetId: "test-portfolio",
      policy,
      // The prompt file lives in the repo, not in the temporary root.
      root: process.cwd(),
      now,
      fetchImpl: (async () =>
        new Response(JSON.stringify({ message: { content: JSON.stringify(output) } }), {
          status: 200,
          headers: { "content-type": "application/json" },
        })) as unknown as typeof fetch,
    });
    expect(outcomes[0]!.method).toBe("ai");
    expect(outcomes[0]!.bucket).toBe("fits_preference");
    expect(outcomes[0]!.reviewReason).toBeNull();
    database.close();
  });

  it("keeps Paul's override ahead of AI-1 in the snapshot", async () => {
    const { database, root, now } = await seedOperatingCompany();
    database.db
      .prepare(
        `INSERT INTO classification_overrides(
          override_id, dataset_id, ticker, bucket_id, reason, previous_bucket_id,
          previous_ai_bucket_id, previous_ai_confidence, remember_as_eval_label,
          effective_from, expires_at, superseded_at, created_at
        ) VALUES ('ovr_demo', 'test-portfolio', 'DEMO', 'speculative_tail', 'Paul decided', NULL,
          NULL, NULL, 1, ?, NULL, NULL, ?)`,
      )
      .run(now, now);

    const snapshot = await createSnapshot(database, {
      datasetId: "test-portfolio",
      root,
      now,
      skipAi1: true,
    });
    const tail = snapshot.buckets.find((bucket) => bucket.bucket === "speculative_tail");
    expect(tail?.weightPct).toBe(100);
    database.close();
  });
});

describe("eval mode writes nothing to the repo", () => {
  it("writes its report only to a gitignored local path", async () => {
    const { writeLocalEvalReport } = await import("../scripts/evals/ai1-local");
    const root = await mkdtemp(path.join(tmpdir(), "keel-eval-"));
    tempDirectories.push(root);

    const filePath = await writeLocalEvalReport(
      {
        generatedAt: "2027-01-15T00:00:00.000Z",
        model: "qwen3.5:9b",
        promptVersion: "ai1/v3",
        datasetId: "local-portfolio",
        totalLabeled: 1,
        evaluated: 1,
        agreed: 1,
        agreementPct: 100,
        validAgreementPct: 100,
        outcomes: { agreed: 1, wrongBucket: 0, abstained: 0, rejected: 0, skipped: 0 },
        rejectionsByReason: {},
        byBucket: { fits_preference: { total: 1, agreed: 1 } },
        disagreements: [],
        rejections: [],
        skipped: [],
      },
      root,
    );

    expect(filePath).toContain("eval-local");
    const files = await readdir(path.join(root, "eval-local"));
    expect(files).toHaveLength(1);
  });
});
