import { afterEach, describe, expect, it } from "vitest";
import { POST as refreshRoute } from "@/app/api/v1/fundamentals/refresh/route";
import { loadSeedConfig } from "@/config/loader";
import { openKeelDatabase } from "@/db/database";
import { refreshFundamentals } from "@/domain/fundamentals/refresh";
import { CACHE_PRUNING_VERSION } from "@/domain/fundamentals/prune";

const policy = await loadSeedConfig(process.cwd());
const originalDeployment = process.env.KEEL_DEPLOYMENT;
const originalDataSource = process.env.KEEL_DATA_SOURCE;

afterEach(() => {
  if (originalDeployment === undefined) delete process.env.KEEL_DEPLOYMENT;
  else process.env.KEEL_DEPLOYMENT = originalDeployment;
  if (originalDataSource === undefined) delete process.env.KEEL_DATA_SOURCE;
  else process.env.KEEL_DATA_SOURCE = originalDataSource;
});

const TICKERS_PAYLOAD = {
  "0": { cik_str: 1234567, ticker: "DEMO", title: "Example Demo Company" },
};

const SUBMISSIONS_PAYLOAD = {
  sic: "7372",
  sicDescription: "Example Software Services",
};

/** A fetch mock that serves tickers, submissions, and companyfacts. */
function secFetchMock() {
  return (async (url: string) => {
    if (String(url).includes("company_tickers")) return jsonResponse(TICKERS_PAYLOAD);
    if (String(url).includes("submissions")) return jsonResponse(SUBMISSIONS_PAYLOAD);
    return jsonResponse({
      facts: {
        "us-gaap": {
          NetIncomeLoss: {
            units: { USD: [{ end: "2027-01-15", val: 100, form: "10-K" }] },
          },
        },
      },
    });
  }) as unknown as typeof fetch;
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

async function seedQueuedHolding() {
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
  return database;
}

describe("fundamentals refresh logic", () => {
  it("fetches fundamentals for a queued holding and caches them", async () => {
    const database = await seedQueuedHolding();
    const summary = await refreshFundamentals(database, {
      datasetId: "test-portfolio",
      policy,
      fetchImpl: (async (url: string) =>
        String(url).includes("company_tickers")
          ? jsonResponse(TICKERS_PAYLOAD)
          : jsonResponse({
              facts: {
                "us-gaap": {
                  NetIncomeLoss: {
                    units: { USD: [{ end: "2027-01-15", val: 100, form: "10-K" }] },
                  },
                },
              },
            })) as unknown as typeof fetch,
    });

    expect(summary.fetched).toBe(1);
    expect(summary.failed).toBe(0);
    expect(summary.outcomes[0]!.status).toBe("fetched");
    const cached = database.db
      .prepare("SELECT COUNT(*) AS count FROM fundamentals WHERE ticker = 'DEMO'")
      .get() as { count: number };
    expect(cached.count).toBe(1);
    database.close();
  });

  it("reports a data gap when SEC has no record for the ticker", async () => {
    const database = await seedQueuedHolding();
    const summary = await refreshFundamentals(database, {
      datasetId: "test-portfolio",
      policy,
      fetchImpl: (async () => jsonResponse({ "0": { cik_str: 1, ticker: "OTHER", title: "Other" } })) as unknown as typeof fetch,
    });

    expect(summary.dataGaps).toBe(1);
    expect(summary.outcomes[0]!.status).toBe("data_gap");
    database.close();
  });

  it("reports a failure when SEC is unreachable", async () => {
    const database = await seedQueuedHolding();
    const summary = await refreshFundamentals(database, {
      datasetId: "test-portfolio",
      policy,
      fetchImpl: (async () => {
        throw new Error("ECONNREFUSED");
      }) as unknown as typeof fetch,
    });

    expect(summary.failed).toBe(1);
    expect(summary.outcomes[0]!.status).toBe("failed");
    database.close();
  });

  it("keeps a fresh cached copy instead of refetching", async () => {
    const database = await seedQueuedHolding();
    const now = new Date().toISOString();
    database.db
      .prepare(
        `INSERT INTO fundamentals(ticker, cik, source, form_type, period_end, is_foreign_filer,
          sic_code, sic_description, payload_json, fetched_at, created_at, pruning_version)
         VALUES ('DEMO', '0001234567', 'sec', '10-K', '2027-01-15', 0, 7372, 'Example Software Services', '{}', ?, ?, ?)`,
      )
      .run(now, now, CACHE_PRUNING_VERSION);

    let called = false;
    const summary = await refreshFundamentals(database, {
      datasetId: "test-portfolio",
      policy,
      fetchImpl: (async () => {
        called = true;
        return jsonResponse({});
      }) as unknown as typeof fetch,
    });

    expect(called).toBe(false);
    expect(summary.cached).toBe(1);
    expect(summary.fetched).toBe(0);
    database.close();
  });

  it("refetches a fresh row from an older pruning version", async () => {
    const database = await seedQueuedHolding();
    const now = new Date().toISOString();
    database.db
      .prepare(
        `INSERT INTO fundamentals(ticker, cik, source, form_type, period_end, is_foreign_filer,
          sic_code, sic_description, payload_json, fetched_at, created_at, pruning_version)
         VALUES ('DEMO', '0001234567', 'sec', '10-K', '2027-01-15', 0, 7372, 'Example Software Services', '{}', ?, ?, 2)`,
      )
      .run(now, now);

    const summary = await refreshFundamentals(database, {
      datasetId: "test-portfolio",
      policy,
      fetchImpl: secFetchMock(),
    });

    expect(summary.fetched).toBe(1);
    expect(summary.cached).toBe(0);
    database.close();
  });

  it("fetches a labeled holding with no fundamentals rows, then reports it cached", async () => {
    // Regression: a fully labeled portfolio with no fundamentals rows returned
    // 0 fetched / 0 fresh / 0 failed / 0 data gaps, because refresh targeted
    // only queued-or-stale holdings and missing fundamentals did not count as
    // stale.
    const database = await seedQueuedHolding();
    const now = new Date().toISOString();

    // Paul has labeled the holding, so it is not queued.
    database.db
      .prepare(
        `INSERT INTO classification_overrides(
          override_id, dataset_id, ticker, bucket_id, reason, previous_bucket_id,
          previous_ai_bucket_id, previous_ai_confidence, remember_as_eval_label,
          effective_from, expires_at, superseded_at, created_at
        ) VALUES ('ovr_demo', 'test-portfolio', 'DEMO', 'fits_preference', 'Paul decided', NULL,
          NULL, NULL, 1, ?, NULL, NULL, ?)`,
      )
      .run(now, now);

    const open = database.db
      .prepare(
        "SELECT COUNT(*) AS count FROM classification_review_queue WHERE dataset_id = 'test-portfolio' AND status = 'open'",
      )
      .get() as { count: number };
    expect(open.count).toBe(0);

    const fetchImpl = secFetchMock();

    const first = await refreshFundamentals(database, {
      datasetId: "test-portfolio",
      policy,
      fetchImpl,
    });
    expect(first.fetched).toBe(1);
    expect(first.outcomes[0]!.status).toBe("fetched");

    // A second refresh finds the cached copy fresh and does not refetch.
    let called = false;
    const second = await refreshFundamentals(database, {
      datasetId: "test-portfolio",
      policy,
      fetchImpl: (async () => {
        called = true;
        return jsonResponse({});
      }) as unknown as typeof fetch,
    });
    expect(called).toBe(false);
    expect(second.cached).toBe(1);
    expect(second.fetched).toBe(0);
    database.close();
  });

  it("excludes money-market, bond, gold, and generic ETF instruments", async () => {
    const database = await seedQueuedHolding();
    const now = new Date().toISOString();
    for (const [ticker, type] of [
      ["CASHX", "money_market_fund"],
      ["BONDX", "bond_fund"],
      ["GOLDX", "etf_gold"],
      ["ETFXX", "etf"],
    ] as const) {
      database.db
        .prepare(
          `INSERT OR IGNORE INTO instruments(ticker, name, instrument_type, cik, exchange, currency, themes_json, sector, created_at, updated_at)
           VALUES (?, 'Example Fund', ?, NULL, NULL, 'USD', '[]', NULL, ?, ?)`,
        )
        .run(ticker, type, now, now);
      database.db
        .prepare(
          `INSERT OR IGNORE INTO positions(position_id, import_id, dataset_id, account_id, ticker, as_of_date,
            shares, price_usd_microdollars, market_value_usd_cents, cost_basis_usd_cents, weight_pct, source_row_number, created_at)
           VALUES (?, 'imp_test', 'test-portfolio', 'acct_test', ?, '2027-01-15', 10, 10000000, 10000, NULL, 10, NULL, ?)`,
        )
        .run(`pos_${ticker}`, ticker, now);
    }

    const summary = await refreshFundamentals(database, {
      datasetId: "test-portfolio",
      policy,
      fetchImpl: (async (url: string) =>
        String(url).includes("company_tickers")
          ? jsonResponse(TICKERS_PAYLOAD)
          : jsonResponse({ facts: {} })) as unknown as typeof fetch,
    });

    // Only the operating company is targeted; the four funds are excluded.
    expect(summary.outcomes.map((outcome) => outcome.ticker)).toEqual(["DEMO"]);
    database.close();
  });

  it("reports a foreign filer as a data gap, not a silent skip", async () => {
    const database = await seedQueuedHolding();
    const summary = await refreshFundamentals(database, {
      datasetId: "test-portfolio",
      policy,
      fetchImpl: (async (url: string) =>
        String(url).includes("company_tickers")
          ? jsonResponse(TICKERS_PAYLOAD)
          : jsonResponse({
              facts: {
                "us-gaap": {
                  NetIncomeLoss: {
                    units: { USD: [{ end: "2027-01-15", val: 100, form: "20-F" }] },
                  },
                },
              },
            })) as unknown as typeof fetch,
    });

    expect(summary.dataGaps).toBe(1);
    expect(summary.fetched).toBe(0);
    expect(summary.outcomes[0]!.status).toBe("data_gap");
    expect(summary.outcomes[0]!.message).toMatch(/foreign filer/i);
    database.close();
  });

  it("refetches a fresh row whose SIC code is missing", async () => {
    // Regression: a row cached before migration 007 has no SIC code, so the
    // sector evidence would stay a data gap forever without a refetch.
    const database = await seedQueuedHolding();
    const now = new Date().toISOString();
    database.db
      .prepare(
        `INSERT INTO fundamentals(ticker, cik, source, form_type, period_end, is_foreign_filer,
          payload_json, fetched_at, created_at, pruning_version)
         VALUES ('DEMO', '0001234567', 'sec', '10-K', '2027-01-15', 0, '{}', ?, ?, ?)`,
      )
      .run(now, now, CACHE_PRUNING_VERSION);

    const summary = await refreshFundamentals(database, {
      datasetId: "test-portfolio",
      policy,
      fetchImpl: secFetchMock(),
    });

    expect(summary.fetched).toBe(1);
    expect(summary.cached).toBe(0);
    database.close();
  });

  it("keeps a fresh row that already has a SIC code", async () => {
    const database = await seedQueuedHolding();
    const now = new Date().toISOString();
    database.db
      .prepare(
        `INSERT INTO fundamentals(ticker, cik, source, form_type, period_end, is_foreign_filer,
          sic_code, sic_description, payload_json, fetched_at, created_at, pruning_version)
         VALUES ('DEMO', '0001234567', 'sec', '10-K', '2027-01-15', 0, 3714, 'Example Motor Vehicle Parts', '{}', ?, ?, ?)`,
      )
      .run(now, now, CACHE_PRUNING_VERSION);

    let called = false;
    const summary = await refreshFundamentals(database, {
      datasetId: "test-portfolio",
      policy,
      fetchImpl: (async () => {
        called = true;
        return jsonResponse({});
      }) as unknown as typeof fetch,
    });

    expect(called).toBe(false);
    expect(summary.cached).toBe(1);
    expect(summary.fetched).toBe(0);
    database.close();
  });
});

describe("fundamentals refresh route", () => {
  it("refuses a non-local deployment", async () => {
    process.env.KEEL_DEPLOYMENT = "non_local";
    process.env.KEEL_DATA_SOURCE = "demo";

    const response = await refreshRoute();
    const body = await response.json();

    expect(response.status).toBe(403);
    expect(body.error.code).toBe("FUNDAMENTALS_REFUSED");
  });

  it("never calls SEC in demo mode and says so", async () => {
    process.env.KEEL_DEPLOYMENT = "local";
    process.env.KEEL_DATA_SOURCE = "demo";

    const response = await refreshRoute();
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.skipped).toBe(true);
    expect(body.reason).toMatch(/synthetic fundamentals/i);
    expect(body.fetched).toBe(0);
    expect(body.outcomes).toEqual([]);
  });
});
