import type { KeelDatabase } from "@/db/database";
import type { KeelConfig } from "@/config/loader";
import { CACHE_PRUNING_VERSION } from "./prune";
import {
  fetchFundamentals,
  fundamentalsAreStale,
  readCachedFundamentals,
  SecFetchError,
} from "./sec";

/**
 * Refresh SEC fundamentals for holdings that need them.
 *
 * Targets every operating-company holding whose fundamentals are missing or
 * older than the freshness budget, regardless of how it was classified or
 * whether it is still queued. A fully labeled portfolio with no fundamentals
 * rows still needs fetching: classification method says nothing about whether
 * the evidence exists.
 *
 * Money-market, bond, gold, and generic ETF instruments are excluded: they are
 * classified by instrument type or registry hint and have no company
 * fundamentals to fetch.
 *
 * Demo mode never calls SEC. The caller checks the data source before calling
 * this, so a demo database is never passed here.
 */

/** Instrument types that have no company fundamentals to fetch. */
const NO_FUNDAMENTALS_TYPES = new Set([
  "money_market_fund",
  "bond_fund",
  "etf_gold",
  "etf",
]);

export interface RefreshOutcome {
  ticker: string;
  status: "fetched" | "cached" | "failed" | "data_gap";
  message: string;
}

export interface RefreshSummary {
  fetched: number;
  cached: number;
  failed: number;
  dataGaps: number;
  outcomes: RefreshOutcome[];
}

export interface RefreshOptions {
  datasetId: string;
  policy: KeelConfig;
  fetchImpl?: typeof fetch;
  now?: string;
}

export async function refreshFundamentals(
  database: KeelDatabase,
  options: RefreshOptions,
): Promise<RefreshSummary> {
  const budgetDays = options.policy.data.refreshCadenceDays.fundamentals ?? 7;
  const now = options.now ? new Date(options.now) : new Date();

  // Every operating-company holding, whatever its classification method.
  const holdings = database.db
    .prepare(
      `SELECT DISTINCT p.ticker AS ticker, i.instrument_type AS instrument_type
       FROM positions p
       JOIN instruments i ON i.ticker = p.ticker
       JOIN imports im ON im.import_id = p.import_id
       WHERE p.dataset_id = ? AND im.status = 'committed'`,
    )
    .all(options.datasetId) as Array<{ ticker: string; instrument_type: string | null }>;

  const needing = holdings
    .filter((row) => !NO_FUNDAMENTALS_TYPES.has(row.instrument_type ?? "other"))
    .map((row) => row.ticker);

  const summary: RefreshSummary = {
    fetched: 0,
    cached: 0,
    failed: 0,
    dataGaps: 0,
    outcomes: [],
  };

  for (const ticker of needing) {
    const existing = readCachedFundamentals(database, ticker);
    // A row cached by an older pruning version is refetched so the cache
    // converges on the current shape.
    const outdatedPruning =
      existing !== null &&
      existing.source === "sec" &&
      (existing.pruningVersion ?? 0) !== CACHE_PRUNING_VERSION;
    // A row cached before migration 007 has no SIC code. It is refetched so
    // the sector evidence converges without a manual cache clear.
    const missingSic =
      existing !== null && existing.source === "sec" && existing.sicCode === null;
    if (
      existing &&
      !fundamentalsAreStale(existing, budgetDays, now) &&
      !outdatedPruning &&
      !missingSic
    ) {
      // A foreign filer's XBRL is partial, so it is a data gap even when the
      // cached copy is fresh.
      if (existing.isForeignFiler) {
        summary.dataGaps += 1;
        summary.outcomes.push({
          ticker,
          status: "data_gap",
          message:
            "This is a foreign filer, so its filing evidence is partial and classification will ask for review.",
        });
        continue;
      }
      summary.cached += 1;
      summary.outcomes.push({
        ticker,
        status: "cached",
        message: "Fundamentals are already fresh; the cached copy was kept.",
      });
      continue;
    }

    try {
      const record = await fetchFundamentals(database, ticker, {
        userAgent: options.policy.data.sec.userAgent,
        rateLimitPerSecond: options.policy.data.sec.rateLimitPerSecond,
        timeoutMs: options.policy.data.sec.timeoutMs,
        fetchImpl: options.fetchImpl,
      });
      if (!record) {
        summary.dataGaps += 1;
        summary.outcomes.push({
          ticker,
          status: "data_gap",
          message: "SEC has no record for this ticker, so it stays a data gap.",
        });
        continue;
      }
      if (record.isForeignFiler) {
        summary.dataGaps += 1;
        summary.outcomes.push({
          ticker,
          status: "data_gap",
          message:
            "This is a foreign filer, so its filing evidence is partial and classification will ask for review.",
        });
        continue;
      }
      summary.fetched += 1;
      summary.outcomes.push({
        ticker,
        status: "fetched",
        message: "Fetched and cached SEC fundamentals.",
      });
    } catch (error) {
      summary.failed += 1;
      summary.outcomes.push({
        ticker,
        status: "failed",
        message:
          error instanceof SecFetchError
            ? error.message
            : "SEC fundamentals could not be fetched for this ticker.",
      });
    }
  }

  return summary;
}
