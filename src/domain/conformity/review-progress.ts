import type { KeelDatabase } from "@/db/database";
import { loadEnginePositions } from "./snapshot";

/**
 * Review progress, counted by how each holding was classified.
 *
 * The counts come from the same classification pipeline the conformity engine
 * uses, not from stored classification rows. Deterministic rules and registry
 * hints are computed during a conformity run and are not always persisted as
 * rows, so counting stored rows alone reported holdings as unclassified while
 * the engine had already filed them — progress said "still need a bucket" next
 * to an empty queue.
 */
export interface ReviewProgress {
  /** Distinct tickers held in committed imports. */
  total: number;
  /** Holdings classified by a person's override. */
  manualLabels: number;
  /** Holdings classified by a deterministic instrument rule. */
  deterministic: number;
  /** Holdings classified by a registry bucket hint. */
  registryHints: number;
  /** Holdings classified by AI-1. Always 0 until AI-1 exists. */
  ai: number;
  /** Holdings with no bucket yet. */
  unclassified: number;
  /** Share of portfolio value that has a bucket. */
  classifiedWeightPct: number;
}

export function reviewProgress(
  database: KeelDatabase,
  datasetId: string,
): ReviewProgress {
  const { positions, decisions } = loadEnginePositions(database, datasetId);

  // One decision per position row; aggregate by ticker so a holding split
  // across accounts counts once, as the review queue does.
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

  let manualLabels = 0;
  let deterministic = 0;
  let registryHints = 0;
  let ai = 0;
  let unclassified = 0;
  let classifiedValue = 0;
  let totalValue = 0;

  for (const [ticker, value] of valueByTicker) {
    totalValue += value;
    const method = methodByTicker.get(ticker);
    if (method === "user_override") {
      manualLabels += 1;
      classifiedValue += value;
    } else if (method === "deterministic_rule") {
      deterministic += 1;
      classifiedValue += value;
    } else if (method === "registry_hint") {
      registryHints += 1;
      classifiedValue += value;
    } else if (method === "ai") {
      ai += 1;
      classifiedValue += value;
    } else {
      unclassified += 1;
    }
  }

  return {
    total: valueByTicker.size,
    manualLabels,
    deterministic,
    registryHints,
    ai,
    unclassified,
    classifiedWeightPct: totalValue > 0 ? (classifiedValue / totalValue) * 100 : 0,
  };
}
