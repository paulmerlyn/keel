/**
 * Fundamentals cache pruning.
 *
 * A full SEC companyfacts payload carries hundreds of XBRL concepts and every
 * historical period. Keel's fact computation reads a handful of them, and
 * Phase 2 durability analysis needs a few more plus bounded history. Storing
 * the whole payload made the local database grow to roughly 108 MB after 40
 * holdings, so the cache keeps an explicit allow-list of concepts and a
 * bounded number of periods per concept.
 *
 * Pruning is lossy by design and versioned: the cache records which pruning
 * version produced a row and what categories were dropped, so a later version
 * can tell an old row from a current one and refetch when it matters.
 */

/** Bump when the allow-list or the history bound changes. */
export const CACHE_PRUNING_VERSION = 6;

/**
 * How many distinct periods to keep per concept.
 *
 * The bound counts distinct period ends, not raw entries, so duplicate and
 * restated filings cannot consume the budget. Twelve distinct periods is
 * enough for trailing-twelve-month work but not five annual observations
 * when quarterly filings are also present. Forty-four periods preserve the
 * maximum configured ten-year annual history plus quarterly observations.
 */
export const MAX_PERIODS_PER_CONCEPT = 44;

/**
 * Concepts kept in the cache.
 *
 * The first group is what fact computation reads today. The second group is
 * what Phase 2 durability analysis will need: leverage, returns, margins, and
 * share counts. Keeping them now avoids a refetch when Phase 2 lands.
 */
export const RETAINED_CONCEPTS: readonly string[] = [
  // Used by AI-1 fact computation today.
  "NetIncomeLoss",
  "NetCashProvidedByUsedInOperatingActivities",
  "Revenues",
  "RevenueFromContractWithCustomerExcludingAssessedTax",
  "EarningsPerShareDiluted",
  "LongTermDebtNoncurrent",
  "LongTermDebtCurrent",
  "LongTermDebt",
  "LongTermDebtAndFinanceLeaseObligations",
  "DebtCurrent",
  "ShortTermBorrowings",
  "LongTermDebtAndFinanceLeaseObligationsCurrent",
  "LongTermDebtAndFinanceLeaseObligationsNoncurrent",
  "CashAndCashEquivalentsAtCarryingValue",
  "IncomeLossFromContinuingOperationsBeforeIncomeTaxesExtraordinaryItemsNoncontrollingInterest",
  "IncomeLossFromContinuingOperationsBeforeIncomeTaxesMinorityInterestAndIncomeLossFromEquityMethodInvestments",

  // Phase 2 durability analysis: balance sheet, returns, margins, shares.
  "Assets",
  "Liabilities",
  "StockholdersEquity",
  "OperatingIncomeLoss",
  "GrossProfit",
  "CostOfRevenue",
  "IncomeTaxExpenseBenefit",
  "InterestExpense",
  "InterestExpenseDebt",
  "InterestAndDebtExpense",
  "InterestExpenseNonoperating",
  "InterestExpenseNonOperating",
  "DepreciationDepletionAndAmortization",
  "DepreciationAndAmortization",
  "Depreciation",
  "AmortizationOfIntangibleAssets",
  "ShareBasedCompensation",
  "PaymentsToAcquirePropertyPlantAndEquipment",
  "PaymentsOfDividends",
  "PaymentsForRepurchaseOfCommonStock",
  "WeightedAverageNumberOfDilutedSharesOutstanding",
  "CommonStockSharesOutstanding",
  "AccountsReceivableNetCurrent",
  "InventoryNet",
  "PropertyPlantAndEquipmentNet",
  "Goodwill",
];

/** Categories dropped by pruning, recorded so a row explains itself. */
export const PRUNED_CATEGORIES: readonly string[] = [
  "concepts outside the retained allow-list",
  "periods beyond the retained history bound",
  "duplicate and restated entries for an already-retained period",
  "taxonomy metadata and entity headers",
];

/**
 * Taxonomies kept in the cache.
 *
 * `us-gaap` is what domestic filers report. `ifrs-full` is what foreign
 * private issuers report on 20-F and 40-F, so keeping it preserves the partial
 * evidence a foreign filer does provide instead of discarding it as an
 * unknown taxonomy. `dei` carries the entity and period headers that explain
 * which filing a fact came from.
 */
export const RETAINED_TAXONOMIES: readonly string[] = ["us-gaap", "ifrs-full", "dei"];

/**
 * IFRS concepts kept for foreign private issuers.
 *
 * IFRS uses different concept names from US GAAP, so the US allow-list would
 * retain nothing from a 20-F. These are the IFRS equivalents of the concepts
 * fact computation and Phase 2 durability analysis need. Fact computation
 * still reads US GAAP only, so a foreign filer remains an explicit data gap
 * today; the evidence is kept so Phase 2 can use it without a refetch.
 */
export const RETAINED_IFRS_CONCEPTS: readonly string[] = [
  "ProfitLoss",
  "ProfitLossBeforeTax",
  "Revenue",
  "CashAndCashEquivalents",
  "Assets",
  "Liabilities",
  "Equity",
  "BorrowingsCurrent",
  "Borrowings",
  "NoncurrentBorrowings",
  "EarningsPerShareBasic",
  "EarningsPerShareDiluted",
  "NetCashProvidedByUsedInOperatingActivities",
  "CashFlowsFromUsedInOperatingActivities",
  "ProfitLossFromOperatingActivities",
  "IncomeTaxExpenseContinuingOperations",
  "FinanceCosts",
  "DepreciationAndAmortisationExpense",
  "PaymentsToAcquirePropertyPlantAndEquipment",
  "PurchaseOfPropertyPlantAndEquipmentClassifiedAsInvestingActivities",
  "PropertyPlantAndEquipment",
  "Goodwill",
  "Inventories",
  "TradeAndOtherReceivables",
  "NumberOfSharesOutstanding",
];

/** The concept allow-list for a taxonomy. */
function conceptsFor(taxonomy: string): readonly string[] {
  if (taxonomy === "ifrs-full") return RETAINED_IFRS_CONCEPTS;
  if (taxonomy === "dei") return RETAINED_DEI_CONCEPTS;
  return RETAINED_CONCEPTS;
}

/**
 * `dei` concepts kept: the entity and period headers that explain which filing
 * a fact came from. These are small and make a cached row self-describing.
 */
export const RETAINED_DEI_CONCEPTS: readonly string[] = [
  "EntityCommonStockSharesOutstanding",
  "EntityPublicFloat",
  "DocumentPeriodEndDate",
  "DocumentFiscalYearFocus",
  "DocumentFiscalPeriodFocus",
];

interface XbrlEntry {
  start?: string;
  end?: string;
  val?: number;
  fy?: number;
  fp?: string;
  form?: string;
  frame?: string;
  accn?: string;
}

interface XbrlConcept {
  units?: Record<string, XbrlEntry[]>;
}

export interface PrunedPayload {
  /** Pruning version that produced this payload. */
  pruningVersion: number;
  /** Concepts kept, for auditability. */
  retainedConcepts: string[];
  /** Categories dropped, so the row explains what is missing. */
  prunedCategories: string[];
  facts: Record<string, Record<string, XbrlConcept>>;
}

/**
 * Keep the most recent distinct periods for a concept, preserving source
 * references.
 *
 * Entries are grouped by period end first, so a concept with many duplicate or
 * restated filings still yields the full history bound. Within a period the
 * annual filing wins, then the most recent accession.
 */
function boundHistory(entries: XbrlEntry[], limit: number): XbrlEntry[] {
  const byPeriod = new Map<string, XbrlEntry[]>();
  for (const entry of entries) {
    const key = entry.end ?? "";
    const bucket = byPeriod.get(key);
    if (bucket) bucket.push(entry);
    else byPeriod.set(key, [entry]);
  }

  const periods = [...byPeriod.keys()].sort((left, right) => right.localeCompare(left));
  const kept: XbrlEntry[] = [];
  for (const period of periods.slice(0, limit)) {
    const candidates = byPeriod.get(period) ?? [];
    const sorted = [...candidates].sort((left, right) => {
      // Prefer annual filings when two entries share a period end.
      const leftAnnual = left.form === "10-K" ? 1 : 0;
      const rightAnnual = right.form === "10-K" ? 1 : 0;
      if (leftAnnual !== rightAnnual) return rightAnnual - leftAnnual;
      // Then the most recent accession, so a restatement wins over the original.
      return (right.accn ?? "").localeCompare(left.accn ?? "");
    });
    const best = sorted[0];
    if (best) kept.push(best);
  }
  return kept;
}

/**
 * Prune a companyfacts payload to the retained concepts and bounded history.
 * Units, period dates, form, and accession references are preserved for every
 * retained entry.
 */
export function pruneCompanyFacts(payload: unknown): PrunedPayload {
  const sourceFacts =
    (payload as { facts?: Record<string, Record<string, XbrlConcept>> })?.facts ?? {};
  const facts: Record<string, Record<string, XbrlConcept>> = {};

  for (const taxonomy of RETAINED_TAXONOMIES) {
    const source = sourceFacts[taxonomy];
    if (!source) continue;
    const retained: Record<string, XbrlConcept> = {};

    for (const concept of conceptsFor(taxonomy)) {
      const bucket = source[concept];
      if (!bucket?.units) continue;
      const units: Record<string, XbrlEntry[]> = {};
      for (const [unitName, entries] of Object.entries(bucket.units)) {
        if (!Array.isArray(entries)) continue;
        units[unitName] = boundHistory(entries, MAX_PERIODS_PER_CONCEPT);
      }
      if (Object.keys(units).length > 0) retained[concept] = { units };
    }

    if (Object.keys(retained).length > 0) facts[taxonomy] = retained;
  }

  const retainedConcepts = Object.entries(facts).flatMap(([taxonomy, concepts]) =>
    Object.keys(concepts).map((concept) => `${taxonomy}:${concept}`),
  );

  return {
    pruningVersion: CACHE_PRUNING_VERSION,
    retainedConcepts,
    prunedCategories: [...PRUNED_CATEGORIES],
    facts,
  };
}

/** True when a cached payload was produced by the current pruning version. */
export function isCurrentPruningVersion(payload: unknown): boolean {
  const version = (payload as { pruningVersion?: unknown })?.pruningVersion;
  return version === CACHE_PRUNING_VERSION;
}
