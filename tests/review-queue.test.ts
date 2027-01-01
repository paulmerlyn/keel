import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { openKeelDatabase } from "@/db/database";
import { createSnapshot } from "@/domain/conformity/snapshot";

const tempDirectories: string[] = [];
const originalDatasetId = process.env.KEEL_DATASET_ID;

afterEach(async () => {
  await Promise.all(tempDirectories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })));
  if (originalDatasetId === undefined) delete process.env.KEEL_DATASET_ID;
  else process.env.KEEL_DATASET_ID = originalDatasetId;
});

/**
 * A synthetic portfolio with two accounts holding the same ticker, so the
 * review page must aggregate value across accounts.
 */
async function seedPortfolio() {
  const root = await mkdtemp(path.join(tmpdir(), "keel-review-"));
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

  const holdings: Array<{ ticker: string; name: string; account: string; value: number }> = [
    { ticker: "BIGCO", name: "Example Big Company", account: "acct_a", value: 600_000 },
    { ticker: "BIGCO", name: "Example Big Company", account: "acct_b", value: 400_000 },
    { ticker: "SMALLCO", name: "Example Small Company", account: "acct_a", value: 100_000 },
  ];

  for (const holding of holdings) {
    database.db
      .prepare(
        `INSERT OR IGNORE INTO instruments(ticker, name, instrument_type, cik, exchange, currency, themes_json, sector, created_at, updated_at)
         VALUES (?, ?, 'other', NULL, NULL, 'USD', '[]', NULL, ?, ?)`,
      )
      .run(holding.ticker, holding.name, now, now);
    database.db
      .prepare(
        `INSERT OR IGNORE INTO positions(position_id, import_id, dataset_id, account_id, ticker, as_of_date,
          shares, price_usd_microdollars, market_value_usd_cents, cost_basis_usd_cents, weight_pct, source_row_number, created_at)
         VALUES (?, 'imp_test', 'test-portfolio', ?, ?, '2027-01-15', 10, NULL, ?, NULL, 50, NULL, ?)`,
      )
      .run(`pos_${holding.ticker}_${holding.account}`, holding.account, holding.ticker, holding.value, now);
  }

  await createSnapshot(database, { datasetId: "test-portfolio", root });
  return database;
}

describe("review queue aggregation", () => {
  it("aggregates a ticker's value across accounts", async () => {
    const database = await seedPortfolio();
    const rows = database.db
      .prepare(
        `SELECT p.ticker AS ticker, SUM(p.market_value_usd_cents) AS value
         FROM positions p
         JOIN imports im ON im.import_id = p.import_id
         WHERE p.dataset_id = 'test-portfolio' AND im.status = 'committed'
         GROUP BY p.ticker`,
      )
      .all() as Array<{ ticker: string; value: number }>;
    const bigco = rows.find((row) => row.ticker === "BIGCO");
    expect(bigco?.value).toBe(1_000_000);
    database.close();
  });

  it("sorts the queue by aggregated value descending", async () => {
    const database = await seedPortfolio();
    const rows = database.db
      .prepare(
        `SELECT p.ticker AS ticker, SUM(p.market_value_usd_cents) AS value
         FROM positions p
         JOIN imports im ON im.import_id = p.import_id
         WHERE p.dataset_id = 'test-portfolio' AND im.status = 'committed'
         GROUP BY p.ticker
         ORDER BY value DESC`,
      )
      .all() as Array<{ ticker: string; value: number }>;
    expect(rows.map((row) => row.ticker)).toEqual(["BIGCO", "SMALLCO"]);
    database.close();
  });

  it("reports progress as labeled count and classified weight", async () => {
    const database = await seedPortfolio();
    const valueRows = database.db
      .prepare(
        `SELECT p.ticker AS ticker, SUM(p.market_value_usd_cents) AS value
         FROM positions p
         JOIN imports im ON im.import_id = p.import_id
         WHERE p.dataset_id = 'test-portfolio' AND im.status = 'committed'
         GROUP BY p.ticker`,
      )
      .all() as Array<{ ticker: string; value: number }>;
    const totalValue = valueRows.reduce((sum, row) => sum + row.value, 0);
    expect(totalValue).toBe(1_100_000);

    const classified = database.db
      .prepare(
        `SELECT ticker FROM classifications
         WHERE dataset_id = 'test-portfolio' AND effective_to IS NULL AND bucket_id <> 'unclassified'`,
      )
      .all() as Array<{ ticker: string }>;
    // Both holdings are unknown operating companies, so nothing is classified yet.
    expect(classified).toEqual([]);
    database.close();
  });
});
