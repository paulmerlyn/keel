import type { KeelDatabase } from "@/db/database";
import { loadEnginePositions } from "./snapshot";
import { readCachedFundamentals } from "@/domain/fundamentals/sec";

/**
 * Holdings view data.
 *
 * Bucket and method come from the same classification pipeline the conformity
 * engine uses, never a second source of truth. Value is aggregated by ticker
 * across accounts, as the review queue and the single-name cap already do.
 */

export interface HoldingRow {
  ticker: string;
  investmentName: string;
  instrumentType: string;
  valueUsdCents: number;
  weightPct: number;
  bucket: string;
  method: string;
  /** Plain-English fundamentals status for this holding. */
  fundamentalsStatus: string;
  /** True when the holding has no bucket yet. */
  needsDecision: boolean;
}

export function holdingsForDataset(
  database: KeelDatabase,
  datasetId: string,
): HoldingRow[] {
  const { positions, decisions } = loadEnginePositions(database, datasetId);

  const methodByTicker = new Map<string, string>();
  for (const decision of decisions) {
    methodByTicker.set(decision.ticker, decision.method);
  }

  const valueByTicker = new Map<string, number>();
  for (const position of positions) {
    valueByTicker.set(
      position.ticker,
      (valueByTicker.get(position.ticker) ?? 0) + position.marketValueUsdCents,
    );
  }

  const nameRows = database.db
    .prepare("SELECT ticker, name, instrument_type FROM instruments")
    .all() as Array<{ ticker: string; name: string | null; instrument_type: string | null }>;
  const nameByTicker = new Map(nameRows.map((row) => [row.ticker, row]));

  const totalValue = [...valueByTicker.values()].reduce((sum, value) => sum + value, 0);

  const rows: HoldingRow[] = [];
  for (const [ticker, value] of valueByTicker) {
    const decision = decisions.find((entry) => entry.ticker === ticker);
    const instrument = nameByTicker.get(ticker);
    const cached = readCachedFundamentals(database, ticker);
    rows.push({
      ticker,
      investmentName: instrument?.name ?? ticker,
      instrumentType: instrument?.instrument_type ?? "other",
      valueUsdCents: value,
      weightPct: totalValue > 0 ? (value / totalValue) * 100 : 0,
      bucket: decision?.bucket ?? "unclassified",
      method: methodByTicker.get(ticker) ?? "unclassified",
      fundamentalsStatus: fundamentalsStatusFor(cached),
      needsDecision: (decision?.bucket ?? "unclassified") === "unclassified",
    });
  }

  return rows.sort((left, right) => right.valueUsdCents - left.valueUsdCents);
}

function fundamentalsStatusFor(
  cached: ReturnType<typeof readCachedFundamentals>,
): string {
  if (!cached) return "No fundamentals cached";
  if (cached.isForeignFiler) return "Foreign filer (partial evidence)";
  if (cached.source === "demo") return "Synthetic demo fundamentals";
  return `Cached ${cached.fetchedAt.slice(0, 10)}`;
}
