import type { KeelConfig } from "@/config/loader";
import {
  annualEntries,
  conceptEntries,
  latestEntry,
  trailingPe,
  trailingTwelveMonths,
  type XbrlEntry,
} from "./facts";
import type { FundamentalsRecord } from "./sec";
import { fundamentalsAreStale } from "./sec";

export const SCORECARD_COMPUTATION_VERSION = "4";

const DOUBLING_ANCHOR_MULTIPLIER = 2;
const FOREIGN_EVIDENCE_FACTOR = 0.5;
const DAY_MS = 86_400_000;
const BALANCE_PERIOD_MATCH_TOLERANCE_DAYS = 7;

export type ScorecardTestId = "debt" | "cash" | "roic" | "stability" | "valuation";
export type ScorecardTrafficLight = "green" | "amber" | "red";
export type ScorecardResultStatus = "scored" | "data_gap" | "not_applicable";

export interface ScorecardInputValue {
  name: string;
  value: number | string | null;
  unit: string;
  period: string | null;
  source: string | null;
}

export interface ScorecardThreshold {
  name: string;
  value: number;
  unit: string;
  parameter: string;
}

export interface ScorecardSubscore {
  name: string;
  score: number;
  weightPct: number;
}

export interface ScorecardTestResult {
  id: ScorecardTestId;
  label: string;
  score: number | null;
  status: ScorecardResultStatus;
  trafficLight: ScorecardTrafficLight | null;
  reason: string;
  inputs: ScorecardInputValue[];
  thresholds: ScorecardThreshold[];
  subscores: ScorecardSubscore[];
}

export interface ScorecardDataGap {
  code: string;
  testId: ScorecardTestId | "overall";
  reason: string;
  concepts: string[];
}

export interface ScorecardConfidenceInputs {
  testCoverage: number;
  scoredTestCount: number;
  totalTestCount: number;
  historyCoverage: number;
  annualObservationCount: number;
  historyYearsRequested: number;
  foreignFiler: boolean;
  foreignEvidence: number;
  priceFreshness: number;
  priceFreshnessBudgetDays: number;
  fundamentalsFreshness: number;
  fundamentalsFreshnessBudgetDays: number;
  weights: KeelConfig["scorecard"]["confidenceWeight"];
}

export interface ScorecardResult {
  ticker: string;
  status: ScorecardResultStatus;
  computedAt: string;
  profileVersion: number;
  policyVersion: number;
  computationVersion: string;
  score: number | null;
  trafficLight: ScorecardTrafficLight | null;
  confidence: number;
  confidenceInputs: ScorecardConfidenceInputs;
  overallThresholds: ScorecardThreshold[];
  provenance: {
    source: "real" | "demo";
    datasetId: string;
    datasetVersion: string;
    fundamentalsFetchedAt: string | null;
    priceDate: string | null;
    periodsUsed: string[];
  };
  tests: ScorecardTestResult[];
  dataGaps: ScorecardDataGap[];
}

export interface ScorecardComputationInput {
  ticker: string;
  instrumentType: string | null;
  sicCode: number | null;
  fundamentals: FundamentalsRecord | null;
  priceUsdCents: number | null;
  priceDate: string | null;
  provenance: {
    source: "real" | "demo";
    datasetId: string;
    datasetVersion: string;
  };
  profileVersion: number;
  policyVersion: number;
  policy: KeelConfig;
  now: string;
}

interface Concept {
  taxonomy: "us-gaap" | "ifrs-full";
  name: string;
  unit: string;
}

interface SelectedBalance {
  date: string | null;
  totalDebt: number | null;
  totalAssets: number | null;
  cash: number | null;
  equity: number | null;
  debtParts: Array<{ name: string; value: number | null }>;
  missingDebtParts: string[];
}

const NET_INCOME: Concept[] = [
  { taxonomy: "us-gaap", name: "NetIncomeLoss", unit: "USD" },
  { taxonomy: "ifrs-full", name: "ProfitLoss", unit: "USD" },
];
const REVENUE: Concept[] = [
  { taxonomy: "us-gaap", name: "Revenues", unit: "USD" },
  { taxonomy: "us-gaap", name: "RevenueFromContractWithCustomerExcludingAssessedTax", unit: "USD" },
  { taxonomy: "ifrs-full", name: "Revenue", unit: "USD" },
];
const OPERATING_CASH_FLOW: Concept[] = [
  { taxonomy: "us-gaap", name: "NetCashProvidedByUsedInOperatingActivities", unit: "USD" },
  { taxonomy: "ifrs-full", name: "CashFlowsFromUsedInOperatingActivities", unit: "USD" },
  { taxonomy: "ifrs-full", name: "NetCashProvidedByUsedInOperatingActivities", unit: "USD" },
];
const CAPITAL_SPENDING: Concept[] = [
  { taxonomy: "us-gaap", name: "PaymentsToAcquirePropertyPlantAndEquipment", unit: "USD" },
  { taxonomy: "us-gaap", name: "PaymentsToAcquireProductiveAssets", unit: "USD" },
  { taxonomy: "ifrs-full", name: "PaymentsToAcquirePropertyPlantAndEquipment", unit: "USD" },
  { taxonomy: "ifrs-full", name: "PurchaseOfPropertyPlantAndEquipmentClassifiedAsInvestingActivities", unit: "USD" },
];
const EPS: Concept[] = [
  { taxonomy: "us-gaap", name: "EarningsPerShareDiluted", unit: "USD/shares" },
  { taxonomy: "ifrs-full", name: "EarningsPerShareDiluted", unit: "USD/shares" },
];
const OPERATING_INCOME: Concept[] = [
  { taxonomy: "us-gaap", name: "OperatingIncomeLoss", unit: "USD" },
  { taxonomy: "ifrs-full", name: "ProfitLossFromOperatingActivities", unit: "USD" },
];
const DEPRECIATION: Concept[] = [
  { taxonomy: "us-gaap", name: "DepreciationDepletionAndAmortization", unit: "USD" },
  { taxonomy: "us-gaap", name: "DepreciationAndAmortization", unit: "USD" },
  { taxonomy: "ifrs-full", name: "DepreciationAndAmortisationExpense", unit: "USD" },
];
const DEPRECIATION_COMPONENT: Concept[] = [
  { taxonomy: "us-gaap", name: "Depreciation", unit: "USD" },
];
const AMORTIZATION_COMPONENT: Concept[] = [
  { taxonomy: "us-gaap", name: "AmortizationOfIntangibleAssets", unit: "USD" },
];
const INTEREST: Concept[] = [
  { taxonomy: "us-gaap", name: "InterestExpense", unit: "USD" },
  { taxonomy: "us-gaap", name: "InterestExpenseDebt", unit: "USD" },
  { taxonomy: "us-gaap", name: "InterestAndDebtExpense", unit: "USD" },
  { taxonomy: "us-gaap", name: "InterestExpenseNonoperating", unit: "USD" },
  { taxonomy: "us-gaap", name: "InterestExpenseNonOperating", unit: "USD" },
  { taxonomy: "ifrs-full", name: "FinanceCosts", unit: "USD" },
];
const PRETAX_INCOME: Concept[] = [
  { taxonomy: "us-gaap", name: "IncomeLossFromContinuingOperationsBeforeIncomeTaxesExtraordinaryItemsNoncontrollingInterest", unit: "USD" },
  { taxonomy: "us-gaap", name: "IncomeLossFromContinuingOperationsBeforeIncomeTaxesMinorityInterestAndIncomeLossFromEquityMethodInvestments", unit: "USD" },
  { taxonomy: "ifrs-full", name: "ProfitLossBeforeTax", unit: "USD" },
];
const TAX_EXPENSE: Concept[] = [
  { taxonomy: "us-gaap", name: "IncomeTaxExpenseBenefit", unit: "USD" },
  { taxonomy: "ifrs-full", name: "IncomeTaxExpenseContinuingOperations", unit: "USD" },
];
const CASH: Concept[] = [
  { taxonomy: "us-gaap", name: "CashAndCashEquivalentsAtCarryingValue", unit: "USD" },
  { taxonomy: "ifrs-full", name: "CashAndCashEquivalents", unit: "USD" },
];
const ASSETS: Concept[] = [
  { taxonomy: "us-gaap", name: "Assets", unit: "USD" },
  { taxonomy: "ifrs-full", name: "Assets", unit: "USD" },
];
const EQUITY: Concept[] = [
  { taxonomy: "us-gaap", name: "StockholdersEquity", unit: "USD" },
  { taxonomy: "ifrs-full", name: "Equity", unit: "USD" },
];
const TOTAL_DEBT: Concept[] = [
  { taxonomy: "us-gaap", name: "LongTermDebt", unit: "USD" },
  { taxonomy: "us-gaap", name: "LongTermDebtAndFinanceLeaseObligations", unit: "USD" },
  { taxonomy: "ifrs-full", name: "Borrowings", unit: "USD" },
];
const CURRENT_DEBT_AGGREGATE: Concept[] = [
  { taxonomy: "us-gaap", name: "DebtCurrent", unit: "USD" },
  { taxonomy: "us-gaap", name: "LongTermDebtAndFinanceLeaseObligationsCurrent", unit: "USD" },
  { taxonomy: "ifrs-full", name: "BorrowingsCurrent", unit: "USD" },
];
const CURRENT_DEBT_LONG_TERM: Concept[] = [
  { taxonomy: "us-gaap", name: "LongTermDebtCurrent", unit: "USD" },
];
const CURRENT_DEBT_SHORT_TERM: Concept[] = [
  { taxonomy: "us-gaap", name: "ShortTermBorrowings", unit: "USD" },
];
const NONCURRENT_DEBT: Concept[] = [
  { taxonomy: "us-gaap", name: "LongTermDebtNoncurrent", unit: "USD" },
  { taxonomy: "us-gaap", name: "LongTermDebtAndFinanceLeaseObligationsNoncurrent", unit: "USD" },
  { taxonomy: "ifrs-full", name: "NoncurrentBorrowings", unit: "USD" },
];

function isFiniteEntry(entry: XbrlEntry): entry is XbrlEntry & { val: number; end: string } {
  return typeof entry.val === "number" && Number.isFinite(entry.val) && typeof entry.end === "string";
}

function entriesFor(record: FundamentalsRecord | null, concepts: Concept[]): XbrlEntry[] {
  if (!record) return [];
  const chosen = new Map<string, { entry: XbrlEntry; priority: number }>();
  concepts.forEach((concept, priority) => {
    const entries = conceptEntries(
      record.payload,
      concept.taxonomy,
      concept.name,
      concept.unit,
    ).filter(isFiniteEntry);
    for (const entry of entries) {
      const key = `${entry.start ?? ""}|${entry.end}`;
      const current = chosen.get(key);
      if (
        !current ||
        priority < current.priority ||
        (priority === current.priority &&
          (entry.accn ?? "").localeCompare(current.entry.accn ?? "") > 0)
      ) {
        chosen.set(key, { entry, priority });
      }
    }
  });
  return [...chosen.values()].map(({ entry }) => entry);
}

function periodOf(entry: XbrlEntry | null): string | null {
  if (!entry?.end) return null;
  return entry.start ? `${entry.start}/${entry.end}` : entry.end;
}

function sourceOf(entry: XbrlEntry | null): string | null {
  return entry?.accn ? `SEC accession ${entry.accn}` : entry?.form ?? null;
}

function usdCents(value: number | null): number | null {
  return value === null ? null : Math.round(value * 100);
}

function addInput(
  name: string,
  value: number | string | null,
  unit: string,
  period: string | null = null,
  source: string | null = null,
): ScorecardInputValue {
  return { name, value, unit, period, source };
}

function addThreshold(
  name: string,
  value: number,
  unit: string,
  parameter: string,
): ScorecardThreshold {
  return { name, value, unit, parameter };
}

function roundScore(value: number): number {
  return Math.round(Math.min(100, Math.max(0, value)) * 100) / 100;
}

/** Piecewise linear score interpolation; anchors are ordered by input value. */
export function interpolateScore(
  value: number,
  anchors: ReadonlyArray<readonly [number, number]>,
): number {
  if (anchors.length < 2) throw new Error("At least two score anchors are required.");
  if (value <= anchors[0]![0]) return roundScore(anchors[0]![1]);
  for (let index = 1; index < anchors.length; index += 1) {
    const [rightValue, rightScore] = anchors[index]!;
    const [leftValue, leftScore] = anchors[index - 1]!;
    if (rightValue <= leftValue) throw new Error("Score anchor values must increase.");
    if (value <= rightValue) {
      const fraction = (value - leftValue) / (rightValue - leftValue);
      return roundScore(leftScore + fraction * (rightScore - leftScore));
    }
  }
  return roundScore(anchors[anchors.length - 1]![1]);
}

function trafficLight(
  score: number | null,
  policy: KeelConfig["scorecard"],
): ScorecardTrafficLight | null {
  if (score === null) return null;
  if (score >= policy.trafficLight.greenMinScore) return "green";
  if (score >= policy.trafficLight.amberMinScore) return "amber";
  return "red";
}

function makeTest(
  id: ScorecardTestId,
  label: string,
  status: ScorecardResultStatus,
  score: number | null,
  reason: string,
  inputs: ScorecardInputValue[] = [],
  thresholds: ScorecardThreshold[] = [],
  subscores: ScorecardSubscore[] = [],
  policy?: KeelConfig["scorecard"],
): ScorecardTestResult {
  return {
    id,
    label,
    score,
    status,
    trafficLight: policy ? trafficLight(score, policy) : null,
    reason,
    inputs,
    thresholds,
    subscores,
  };
}

function gapTest(
  id: ScorecardTestId,
  label: string,
  reason: string,
  inputs: ScorecardInputValue[],
  thresholds: ScorecardThreshold[],
  policy: KeelConfig["scorecard"],
  dataGaps: ScorecardDataGap[],
  concepts: string[],
  code = "required_concept_unavailable",
): ScorecardTestResult {
  dataGaps.push({ code, testId: id, reason, concepts });
  return makeTest(id, label, "data_gap", null, reason, inputs, thresholds, [], policy);
}

function conceptsNames(concepts: Concept[]): string[] {
  return concepts.map((concept) => `${concept.taxonomy}:${concept.name}`);
}

function valueAt(entries: XbrlEntry[], date: string): XbrlEntry | null {
  return latestEntry(entries.filter((entry) => entry.end === date));
}

function balanceDates(record: FundamentalsRecord | null): string[] {
  const concepts = [
    ...ASSETS,
    ...CASH,
    ...EQUITY,
    ...TOTAL_DEBT,
    ...CURRENT_DEBT_AGGREGATE,
    ...CURRENT_DEBT_LONG_TERM,
    ...CURRENT_DEBT_SHORT_TERM,
    ...NONCURRENT_DEBT,
  ];
  return [...new Set(concepts.flatMap((concept) =>
    entriesFor(record, [concept]).map((entry) => entry.end).filter((end): end is string => !!end),
  ))].sort((left, right) => right.localeCompare(left));
}

function balanceAt(record: FundamentalsRecord | null, date: string | null): SelectedBalance {
  if (!date) {
    return {
      date: null,
      totalDebt: null,
      totalAssets: null,
      cash: null,
      equity: null,
      debtParts: [
        { name: "currentDebt", value: null },
        { name: "noncurrentDebt", value: null },
      ],
      missingDebtParts: ["current debt", "noncurrent debt"],
    };
  }

  const reportedTotal = valueAt(entriesFor(record, TOTAL_DEBT), date);
  const aggregateCurrent = valueAt(entriesFor(record, CURRENT_DEBT_AGGREGATE), date);
  const longCurrent = valueAt(entriesFor(record, CURRENT_DEBT_LONG_TERM), date);
  const shortCurrent = valueAt(entriesFor(record, CURRENT_DEBT_SHORT_TERM), date);
  const noncurrent = valueAt(entriesFor(record, NONCURRENT_DEBT), date);
  const assets = valueAt(entriesFor(record, ASSETS), date);
  const cash = valueAt(entriesFor(record, CASH), date);
  const equity = valueAt(entriesFor(record, EQUITY), date);
  const missingDebtParts: string[] = [];
  let currentDebt: number | null = null;
  const debtParts: SelectedBalance["debtParts"] = [];

  if (reportedTotal) {
    debtParts.push({ name: "reportedTotalDebt", value: reportedTotal.val! });
  } else if (aggregateCurrent) {
    currentDebt = aggregateCurrent.val!;
    debtParts.push({
      name: "currentDebt",
      value: currentDebt,
    });
  } else {
    const knownCurrentParts = [longCurrent, shortCurrent].filter(
      (entry): entry is XbrlEntry => entry !== null,
    );
    if (knownCurrentParts.length > 0) {
      currentDebt = knownCurrentParts.reduce((sum, entry) => sum + entry.val!, 0);
      if (longCurrent) debtParts.push({ name: "longTermDebtCurrent", value: longCurrent.val! });
      if (shortCurrent) debtParts.push({ name: "shortTermBorrowings", value: shortCurrent.val! });
    } else {
      missingDebtParts.push("current portion of debt");
      debtParts.push({ name: "currentDebt", value: null });
    }
  }
  if (!reportedTotal && noncurrent) {
    debtParts.push({ name: "noncurrentDebt", value: noncurrent.val! });
  } else if (!reportedTotal) {
    missingDebtParts.push("noncurrent debt");
    debtParts.push({ name: "noncurrentDebt", value: null });
  }

  return {
    date,
    totalDebt: reportedTotal
      ? reportedTotal.val!
      : currentDebt !== null && noncurrent
        ? currentDebt + noncurrent.val!
        : null,
    totalAssets: assets?.val ?? null,
    cash: cash?.val ?? null,
    equity: equity?.val ?? null,
    debtParts,
    missingDebtParts,
  };
}

function emptyBalance(): SelectedBalance {
  return balanceAt(null, null);
}

function latestBalance(record: FundamentalsRecord | null): SelectedBalance {
  const dates = balanceDates(record);
  let latest: SelectedBalance | null = null;
  let latestDebtAndCash: SelectedBalance | null = null;
  for (const date of dates) {
    const balance = balanceAt(record, date);
    latest ??= balance;
    if (balance.totalDebt !== null && balance.cash !== null) {
      latestDebtAndCash ??= balance;
      if (balance.equity !== null) return balance;
    }
  }
  return latestDebtAndCash ?? latest ?? emptyBalance();
}

function debtGapReason(test: "Debt load" | "ROIC", balance: SelectedBalance): string {
  const noncurrentReported = balance.debtParts.some(
    (part) => part.name === "noncurrentDebt" && part.value !== null,
  );
  if (
    noncurrentReported &&
    balance.missingDebtParts.includes("current portion of debt")
  ) {
    return `${test} cannot be scored because the current debt portion is not reported; Keel will not assume it is zero`;
  }
  return `${test} cannot be scored because total debt cannot be determined from the reported debt portions`;
}

interface TtmSelection {
  entry: XbrlEntry | null;
  stale: boolean;
}

function trailingInput(
  entries: XbrlEntry[],
  asOf: string,
): TtmSelection {
  const asOfMs = Date.parse(asOf);
  if (!Number.isFinite(asOfMs)) {
    throw new Error("Scorecard computation time must be a valid date.");
  }
  const cutoffMs = asOfMs - 365 * DAY_MS;
  const asOfDate = new Date(asOfMs).toISOString().slice(0, 10);
  const cutoffDate = new Date(cutoffMs).toISOString().slice(0, 10);
  const eligible = entries.filter(
    (entry) =>
      !!entry.end &&
      entry.end >= cutoffDate &&
      entry.end <= asOfDate,
  );
  const entry = trailingTwelveMonths(eligible);
  if (entry) return { entry, stale: false };

  const latestAvailable = trailingTwelveMonths(
    entries.filter((item) => !!item.end && item.end <= asOfDate),
  );
  return {
    entry: null,
    stale: !!latestAvailable?.end && latestAvailable.end < cutoffDate,
  };
}

function priorCompleteBalance(
  record: FundamentalsRecord | null,
  currentDate: string | null,
): SelectedBalance {
  if (!currentDate) return emptyBalance();
  const current = Date.parse(currentDate);
  if (!Number.isFinite(current)) return emptyBalance();
  for (const date of balanceDates(record)) {
    const days = (current - Date.parse(date)) / DAY_MS;
    if (days < 360 || days > 370) continue;
    const balance = balanceAt(record, date);
    if (
      balance.totalDebt !== null &&
      balance.cash !== null &&
      balance.equity !== null
    ) {
      return balance;
    }
  }
  return emptyBalance();
}

function trailingDepreciation(record: FundamentalsRecord | null, asOf: string): TtmSelection {
  const aggregate = trailingInput(entriesFor(record, DEPRECIATION), asOf);
  if (aggregate.entry) return aggregate;

  const depreciation = trailingInput(entriesFor(record, DEPRECIATION_COMPONENT), asOf);
  const amortization = trailingInput(entriesFor(record, AMORTIZATION_COMPONENT), asOf);
  const left = depreciation.entry;
  const right = amortization.entry;
  if (left?.start && left.end && right?.start && right.end) {
    const durationDifference = Math.abs(
      (Date.parse(left.end) - Date.parse(left.start)) -
        (Date.parse(right.end) - Date.parse(right.start)),
    ) / DAY_MS;
    const endDifference = Math.abs(Date.parse(left.end) - Date.parse(right.end)) / DAY_MS;
    if (
      Number.isFinite(durationDifference) &&
      Number.isFinite(endDifference) &&
      durationDifference <= BALANCE_PERIOD_MATCH_TOLERANCE_DAYS &&
      endDifference <= BALANCE_PERIOD_MATCH_TOLERANCE_DAYS
    ) {
      const selectedEnd = left.end >= right.end ? left.end : right.end;
      return {
        entry: {
          start: left.start <= right.start ? left.start : right.start,
          end: selectedEnd,
          val: left.val! + right.val!,
          form: left.form ?? right.form,
          accn: left.accn ?? right.accn,
        },
        stale: false,
      };
    }
  }
  return { entry: null, stale: aggregate.stale || depreciation.stale || amortization.stale };
}

function testDebt(
  record: FundamentalsRecord | null,
  policy: KeelConfig["scorecard"],
  dataGaps: ScorecardDataGap[],
  asOf: string,
): ScorecardTestResult {
  const opIncomeEntries = entriesFor(record, OPERATING_INCOME);
  const interestEntries = entriesFor(record, INTEREST);
  const opIncomeSelection = trailingInput(opIncomeEntries, asOf);
  const depreciationSelection = trailingDepreciation(record, asOf);
  const interestSelection = trailingInput(interestEntries, asOf);
  const opIncome = opIncomeSelection.entry;
  const depreciation = depreciationSelection.entry;
  const interest = interestSelection.entry;
  const balance = latestBalance(record);
  const inputs = [
    addInput("operatingIncome", usdCents(opIncome?.val ?? null), "usd_cents", periodOf(opIncome), sourceOf(opIncome)),
    addInput("depreciationAndAmortization", usdCents(depreciation?.val ?? null), "usd_cents", periodOf(depreciation), sourceOf(depreciation)),
    addInput("ebitda", usdCents(opIncome && depreciation ? opIncome.val! + depreciation.val! : null), "usd_cents", periodOf(opIncome), null),
    ...balance.debtParts.map((part) => addInput(part.name, usdCents(part.value), "usd_cents", balance.date)),
    addInput("totalDebt", usdCents(balance.totalDebt), "usd_cents", balance.date),
    addInput("cash", usdCents(balance.cash), "usd_cents", balance.date),
    addInput("interestExpense", usdCents(interest?.val ?? null), "usd_cents", periodOf(interest), sourceOf(interest)),
  ];
  const thresholds = [
    addThreshold("netCashLeverage", 0, "ratio", "constant:leverage-zero"),
    addThreshold("maxNetDebtToEbitda", policy.maxNetDebtToEbitda, "ratio", "scorecard.maxNetDebtToEbitda"),
    addThreshold("doubleMaxNetDebtToEbitda", DOUBLING_ANCHOR_MULTIPLIER * policy.maxNetDebtToEbitda, "ratio", "scorecard.maxNetDebtToEbitda x 2"),
    addThreshold("minimumInterestCoverage", policy.minInterestCoverage, "ratio", "scorecard.minInterestCoverage"),
    addThreshold("doubleMinimumInterestCoverage", DOUBLING_ANCHOR_MULTIPLIER * policy.minInterestCoverage, "ratio", "scorecard.minInterestCoverage x 2"),
    addThreshold("zeroScoreInterestCoverage", 1, "ratio", "constant:interest-coverage-zero-score"),
    addThreshold("noInterestExpenseAnchor", 0, "usd_cents", "constant:zero-interest"),
  ];
  const missing: string[] = [];
  if (!opIncome) missing.push(...conceptsNames(OPERATING_INCOME));
  if (!depreciation) {
    missing.push(
      ...conceptsNames([
        ...DEPRECIATION,
        ...DEPRECIATION_COMPONENT,
        ...AMORTIZATION_COMPONENT,
      ]),
    );
  }
  if (interestSelection.stale) missing.push(...conceptsNames(INTEREST));
  if (balance.totalDebt === null) {
    missing.push(...balance.missingDebtParts.map((part) => `balance:${part}`));
  }
  if (balance.cash === null) missing.push(...conceptsNames(CASH));
  if (missing.length > 0) {
    const staleTtm = [
      opIncomeSelection,
      depreciationSelection,
      interestSelection,
    ].some((selection) => selection.stale);
    const reason = staleTtm
      ? "Debt load cannot be scored because required figures are older than the trailing twelve months"
      : balance.totalDebt === null
        ? debtGapReason("Debt load", balance)
        : "Debt load cannot be scored because required cash, EBITDA, or interest figures are missing";
    return gapTest(
      "debt",
      "Debt load",
      reason,
      inputs,
      thresholds,
      policy,
      dataGaps,
      [...new Set(missing)],
      staleTtm ? "stale_ttm_input" : undefined,
    );
  }

  const ebitda = opIncome!.val! + depreciation!.val!;
  const netDebt = balance.totalDebt! - balance.cash!;
  const leverage = ebitda <= 0 && netDebt > 0 ? null : netDebt <= 0 ? 0 : netDebt / ebitda;
  const leverageScore =
    leverage === null
      ? 0
      : interpolateScore(leverage, [
          [0, 100],
          [policy.maxNetDebtToEbitda, 50],
          [DOUBLING_ANCHOR_MULTIPLIER * policy.maxNetDebtToEbitda, 0],
        ]);
  const interestExpense = interest ? Math.abs(interest.val!) : null;
  const debtFromReportedComponents =
    !balance.debtParts.some((part) => part.name === "reportedTotalDebt");
  const coverage =
    interestExpense === null
      ? null
      : interestExpense === 0 && ebitda > 0
      ? null
      : interestExpense === 0
        ? 0
        : ebitda / interestExpense;
  const coverageScore =
    interestExpense === null
      ? null
      : coverage === null
      ? 100
      : interpolateScore(coverage, [
          [1, 0],
          [policy.minInterestCoverage, 50],
          [DOUBLING_ANCHOR_MULTIPLIER * policy.minInterestCoverage, 100],
        ]);
  inputs.push(
    addInput("netDebt", usdCents(netDebt), "usd_cents", balance.date),
    addInput("netDebtToEbitda", leverage ?? "not meaningful", "ratio", periodOf(opIncome)),
    addInput(
      "interestCoverage",
      interestExpense === null ? "not reported" : coverage ?? "unbounded",
      "ratio",
      periodOf(interest),
    ),
  );
  const subscores: ScorecardSubscore[] = [{
    name: "leverage",
    score: leverageScore,
    weightPct: coverageScore === null ? 100 : policy.debtSubWeight.leverage,
  }];
  if (coverageScore !== null) {
    subscores.push({
      name: "interestCoverage",
      score: coverageScore,
      weightPct: policy.debtSubWeight.coverage,
    });
  } else {
    dataGaps.push({
      code: "interest_expense_unavailable",
      testId: "debt",
      reason: "Interest expense was not reported, so debt load uses net debt to EBITDA alone",
      concepts: conceptsNames(INTEREST),
    });
  }
  const score = coverageScore === null
    ? leverageScore
    : roundScore(
        (leverageScore * policy.debtSubWeight.leverage +
          coverageScore * policy.debtSubWeight.coverage) /
          100,
      );
  const reason =
    coverageScore === null
      ? `${ebitda <= 0 && netDebt > 0 ? "EBITDA is zero or negative while the company has net debt; " : ""}Interest expense was not reported, so debt load uses net debt to EBITDA alone`
      : ebitda <= 0 && netDebt > 0
      ? "EBITDA is zero or negative while the company has net debt"
      : interestExpense === 0 && ebitda > 0
        ? "The company has no interest expense and positive EBITDA"
        : "Leverage and interest coverage are combined using the configured debt-test weights";
  const derivationNote = debtFromReportedComponents
    ? "; total debt is calculated from reported current and noncurrent amounts for the same balance-sheet date"
    : "";
  return makeTest(
    "debt",
    "Debt load",
    "scored",
    score,
    `${reason}${derivationNote}`,
    inputs,
    thresholds,
    subscores,
    policy,
  );
}

const ANNUAL_PERIOD_MATCH_TOLERANCE_DAYS = 7;
type CashPeriod = [XbrlEntry, XbrlEntry, XbrlEntry, XbrlEntry];

function durationDays(entry: XbrlEntry): number | null {
  if (!entry.start || !entry.end) return null;
  const start = Date.parse(entry.start);
  const end = Date.parse(entry.end);
  if (!Number.isFinite(start) || !Number.isFinite(end)) return null;
  return Math.round((end - start) / DAY_MS);
}

function endDateDistanceDays(left: XbrlEntry, right: XbrlEntry): number | null {
  if (!left.end || !right.end) return null;
  const leftEnd = Date.parse(left.end);
  const rightEnd = Date.parse(right.end);
  if (!Number.isFinite(leftEnd) || !Number.isFinite(rightEnd)) return null;
  return Math.round(Math.abs(leftEnd - rightEnd) / DAY_MS);
}

function matchAnnualPeriod(
  anchor: XbrlEntry,
  candidates: XbrlEntry[],
  used: Set<XbrlEntry>,
): XbrlEntry | null {
  const anchorDuration = durationDays(anchor);
  if (anchorDuration === null) return null;
  const matches = candidates
    .filter((candidate) => {
      const distance = endDateDistanceDays(anchor, candidate);
      const candidateDuration = durationDays(candidate);
      return (
        !used.has(candidate) &&
        distance !== null &&
        distance <= ANNUAL_PERIOD_MATCH_TOLERANCE_DAYS &&
        candidateDuration !== null &&
        Math.abs(candidateDuration - anchorDuration) <= ANNUAL_PERIOD_MATCH_TOLERANCE_DAYS
      );
    })
    .sort((left, right) => {
      const leftDistance = endDateDistanceDays(anchor, left)!;
      const rightDistance = endDateDistanceDays(anchor, right)!;
      if (leftDistance !== rightDistance) return leftDistance - rightDistance;
      return (right.accn ?? "").localeCompare(left.accn ?? "");
    });
  return matches[0] ?? null;
}

function matchingAnnualPeriods(
  record: FundamentalsRecord | null,
): { periods: CashPeriod[]; availableCounts: number[] } {
  const concepts = [NET_INCOME, REVENUE, OPERATING_CASH_FLOW, CAPITAL_SPENDING];
  const series = concepts.map((items) =>
    annualEntries(entriesFor(record, items)).filter(isFiniteEntry),
  );
  const [income = [], revenue = [], cashFlow = [], capex = []] = series;
  const used = [new Set<XbrlEntry>(), new Set<XbrlEntry>(), new Set<XbrlEntry>()];
  const periods: CashPeriod[] = [];

  for (const anchor of income) {
    const matchedRevenue = matchAnnualPeriod(anchor, revenue, used[0]!);
    const matchedCashFlow = matchAnnualPeriod(anchor, cashFlow, used[1]!);
    const matchedCapex = matchAnnualPeriod(anchor, capex, used[2]!);
    if (!matchedRevenue || !matchedCashFlow || !matchedCapex) continue;
    used[0]!.add(matchedRevenue);
    used[1]!.add(matchedCashFlow);
    used[2]!.add(matchedCapex);
    periods.push([anchor, matchedRevenue, matchedCashFlow, matchedCapex]);
  }

  return {
    periods,
    availableCounts: series.map((entries) => entries.length),
  };
}

function testCash(
  record: FundamentalsRecord | null,
  policy: KeelConfig["scorecard"],
  dataGaps: ScorecardDataGap[],
): ScorecardTestResult {
  const { periods: availablePeriods, availableCounts } = matchingAnnualPeriods(record);
  const periods = availablePeriods.slice(0, policy.cashWindowYears);
  const selectedEntries = periods.flat();
  const periodEnds = periods.map(([income]) => income.end!);
  const netIncomeTotal = periods.reduce((sum, [income]) => sum + income.val!, 0);
  const revenueTotal = periods.reduce((sum, [, revenue]) => sum + revenue.val!, 0);
  const operatingCashFlowTotal = periods.reduce((sum, [, , cashFlow]) => sum + cashFlow.val!, 0);
  const capitalSpendingTotal = periods.reduce((sum, [, , , capex]) => sum + Math.abs(capex.val!), 0);
  const freeCashFlowTotal = operatingCashFlowTotal - capitalSpendingTotal;
  const inputs = selectedEntries.map((entry, index) =>
    addInput(
      ["netIncome", "revenue", "operatingCashFlow", "capitalSpending"][index % 4]!,
      usdCents(entry.val!),
      "usd_cents",
      entry.end,
      sourceOf(entry),
    ),
  );
  if (periods.length > 0) {
    inputs.push(
      addInput("netIncomeTotal", usdCents(netIncomeTotal), "usd_cents", periodEnds.join(",")),
      addInput("revenueTotal", usdCents(revenueTotal), "usd_cents", periodEnds.join(",")),
      addInput("operatingCashFlowTotal", usdCents(operatingCashFlowTotal), "usd_cents", periodEnds.join(",")),
      addInput("capitalSpendingTotal", usdCents(capitalSpendingTotal), "usd_cents", periodEnds.join(",")),
      addInput("freeCashFlowTotal", usdCents(freeCashFlowTotal), "usd_cents", periodEnds.join(",")),
    );
  }
  const thresholds = [
    addThreshold("zeroFcfMargin", 0, "pct", "constant:zero-margin"),
    addThreshold("minimumFcfMarginPct", policy.minFcfMarginPct, "pct", "scorecard.minFcfMarginPct"),
    addThreshold("doubleMinimumFcfMarginPct", DOUBLING_ANCHOR_MULTIPLIER * policy.minFcfMarginPct, "pct", "scorecard.minFcfMarginPct x 2"),
    addThreshold("minimumFcfConversion", policy.minFcfConversion, "ratio", "scorecard.minFcfConversion"),
    addThreshold("fullFcfConversion", 1, "ratio", "constant:fcf-conversion-one"),
    addThreshold("cashWindowYears", policy.cashWindowYears, "years", "scorecard.cashWindowYears"),
    addThreshold("cashMarginWeight", policy.cashSubWeight.margin, "pct", "scorecard.cashSubWeight.margin"),
    addThreshold("cashConversionWeight", policy.cashSubWeight.conversion, "pct", "scorecard.cashSubWeight.conversion"),
  ];
  const missing: string[] = [];
  if (availableCounts[0]! < policy.cashWindowYears) missing.push(...conceptsNames(NET_INCOME));
  if (availableCounts[1]! < policy.cashWindowYears) missing.push(...conceptsNames(REVENUE));
  if (availableCounts[2]! < policy.cashWindowYears) missing.push(...conceptsNames(OPERATING_CASH_FLOW));
  if (availableCounts[3]! < policy.cashWindowYears) missing.push(...conceptsNames(CAPITAL_SPENDING));
  if (periods.length < policy.cashWindowYears) {
    return gapTest(
      "cash",
      "Cash generation",
      `Cash generation needs ${policy.cashWindowYears} matching annual periods; only ${periods.length} are available`,
      inputs,
      thresholds,
      policy,
      dataGaps,
      [...new Set(missing.length ? missing : ["matching annual cash-flow periods"])],
    );
  }
  if (revenueTotal <= 0) {
    return gapTest(
      "cash",
      "Cash generation",
      "Cash generation cannot be scored because the selected periods have no positive revenue",
      inputs,
      thresholds,
      policy,
      dataGaps,
      ["positive revenue denominator"],
    );
  }

  const fcfMarginPct = (freeCashFlowTotal / revenueTotal) * 100;
  const marginScore = interpolateScore(fcfMarginPct, [
    [0, 0],
    [policy.minFcfMarginPct, 50],
    [DOUBLING_ANCHOR_MULTIPLIER * policy.minFcfMarginPct, 100],
  ]);
  inputs.push(addInput("fcfMargin", fcfMarginPct, "pct", periodEnds.join(",")));
  if (netIncomeTotal <= 0) {
    const score = marginScore;
    return makeTest(
      "cash",
      "Cash generation",
      "scored",
      score,
      "Three-year net income is zero or negative, so cash generation is scored on FCF margin alone",
      inputs,
      thresholds,
      [{ name: "fcfMargin", score: marginScore, weightPct: 100 }],
      policy,
    );
  }

  const fcfConversion = freeCashFlowTotal / netIncomeTotal;
  const conversionScore = interpolateScore(fcfConversion, [
    [0, 0],
    [policy.minFcfConversion, 50],
    [1, 100],
  ]);
  inputs.push(addInput("fcfConversion", fcfConversion, "ratio", periodEnds.join(",")));
  const score = roundScore(
    (marginScore * policy.cashSubWeight.margin +
      conversionScore * policy.cashSubWeight.conversion) /
      100,
  );
  return makeTest(
    "cash",
    "Cash generation",
    "scored",
    score,
    "Three-year FCF margin and conversion are combined using the configured cash-test weights",
    inputs,
    thresholds,
    [
      { name: "fcfMargin", score: marginScore, weightPct: policy.cashSubWeight.margin },
      { name: "fcfConversion", score: conversionScore, weightPct: policy.cashSubWeight.conversion },
    ],
    policy,
  );
}

function financialCompany(sicCode: number | null, policy: KeelConfig["scorecard"]): boolean {
  return sicCode !== null &&
    policy.financialSicRanges.some((range) => sicCode >= range.start && sicCode <= range.end);
}

function notApplicableFinancial(
  id: "debt" | "cash" | "roic",
  label: string,
  policy: KeelConfig["scorecard"],
): ScorecardTestResult {
  return makeTest(
    id,
    label,
    "not_applicable",
    null,
    "This financial company borrows and lends as part of its business, so this test would be misleading",
    [],
    [],
    [],
    policy,
  );
}

function testRoic(
  record: FundamentalsRecord | null,
  policy: KeelConfig["scorecard"],
  dataGaps: ScorecardDataGap[],
  asOf: string,
): ScorecardTestResult {
  const operatingIncomeSelection = trailingInput(entriesFor(record, OPERATING_INCOME), asOf);
  const taxExpenseSelection = trailingInput(entriesFor(record, TAX_EXPENSE), asOf);
  const pretaxIncomeSelection = trailingInput(entriesFor(record, PRETAX_INCOME), asOf);
  const operatingIncome = operatingIncomeSelection.entry;
  const taxExpense = taxExpenseSelection.entry;
  const pretaxIncome = pretaxIncomeSelection.entry;
  const balance = latestBalance(record);
  const previous = priorCompleteBalance(record, balance.date);
  const currentInvestedCapital =
    balance.totalDebt !== null && balance.equity !== null && balance.cash !== null
      ? balance.totalDebt + balance.equity - balance.cash
      : null;
  const previousInvestedCapital =
    previous.totalDebt !== null && previous.equity !== null && previous.cash !== null
      ? previous.totalDebt + previous.equity - previous.cash
      : null;
  const useAverage = currentInvestedCapital !== null && previousInvestedCapital !== null;
  const investedCapital = currentInvestedCapital === null
    ? null
    : useAverage
      ? (currentInvestedCapital + previousInvestedCapital!) / 2
      : currentInvestedCapital;
  const totalAssetsAvailable =
    balance.totalAssets !== null && balance.totalAssets > 0;
  const minInvestedCapitalUsd = totalAssetsAvailable
    ? (balance.totalAssets! * policy.minInvestedCapitalPctOfAssets) / 100
    : 0;
  const inputs = [
    addInput("operatingIncome", usdCents(operatingIncome?.val ?? null), "usd_cents", periodOf(operatingIncome), sourceOf(operatingIncome)),
    addInput("taxExpense", usdCents(taxExpense?.val ?? null), "usd_cents", periodOf(taxExpense), sourceOf(taxExpense)),
    addInput("pretaxIncome", usdCents(pretaxIncome?.val ?? null), "usd_cents", periodOf(pretaxIncome), sourceOf(pretaxIncome)),
    addInput("currentDebt", usdCents(balance.totalDebt), "usd_cents", balance.date),
    addInput("currentEquity", usdCents(balance.equity), "usd_cents", balance.date),
    addInput("currentCash", usdCents(balance.cash), "usd_cents", balance.date),
    addInput("currentTotalAssets", usdCents(balance.totalAssets), "usd_cents", balance.date),
    addInput("currentInvestedCapital", usdCents(currentInvestedCapital), "usd_cents", balance.date),
    addInput("priorDebt", usdCents(previous.totalDebt), "usd_cents", previous.date),
    addInput("priorEquity", usdCents(previous.equity), "usd_cents", previous.date),
    addInput("priorCash", usdCents(previous.cash), "usd_cents", previous.date),
    addInput("priorTotalAssets", usdCents(previous.totalAssets), "usd_cents", previous.date),
    addInput("priorInvestedCapital", usdCents(previousInvestedCapital), "usd_cents", previous.date),
  ];
  const thresholds = [
    addThreshold("zeroRoic", 0, "pct", "constant:zero-roic"),
    addThreshold("minimumRoicPct", policy.minRoicPct, "pct", "scorecard.minRoicPct"),
    addThreshold("doubleMinimumRoicPct", DOUBLING_ANCHOR_MULTIPLIER * policy.minRoicPct, "pct", "scorecard.minRoicPct x 2"),
    addThreshold("effectiveTaxRateMinPct", policy.effectiveTaxRateMinPct, "pct", "scorecard.effectiveTaxRateMinPct"),
    addThreshold("effectiveTaxRateMaxPct", policy.effectiveTaxRateMaxPct, "pct", "scorecard.effectiveTaxRateMaxPct"),
    addThreshold("minInvestedCapitalPctOfAssets", policy.minInvestedCapitalPctOfAssets, "pct", "scorecard.minInvestedCapitalPctOfAssets"),
    addThreshold("nearZeroInvestedCapitalUsdCents", Math.round(minInvestedCapitalUsd * 100), "usd_cents", "scorecard.minInvestedCapitalPctOfAssets"),
  ];
  const missing: string[] = [];
  if (!operatingIncome) missing.push(...conceptsNames(OPERATING_INCOME));
  if (!taxExpense) missing.push(...conceptsNames(TAX_EXPENSE));
  if (!pretaxIncome) missing.push(...conceptsNames(PRETAX_INCOME));
  if (balance.totalDebt === null) missing.push(...balance.missingDebtParts.map((part) => `balance:${part}`));
  if (balance.equity === null) missing.push(...conceptsNames(EQUITY));
  if (balance.cash === null) missing.push(...conceptsNames(CASH));
  if (missing.length > 0) {
    const staleTtm = [
      operatingIncomeSelection,
      taxExpenseSelection,
      pretaxIncomeSelection,
    ].some((selection) => selection.stale);
    const reason = staleTtm
      ? "ROIC cannot be scored because required figures are older than the trailing twelve months"
      : balance.totalDebt === null
        ? debtGapReason("ROIC", balance)
        : "ROIC cannot be scored because required operating-income, tax, equity, or cash figures are missing";
    return gapTest(
      "roic",
      "Return on capital",
      reason,
      inputs,
      thresholds,
      policy,
      dataGaps,
      [...new Set(missing)],
      staleTtm ? "stale_ttm_input" : undefined,
    );
  }
  if (pretaxIncome!.val === 0) {
    const reason = "ROIC cannot be scored because pre-tax income is zero, so the effective tax rate cannot be calculated";
    dataGaps.push({
      code: "invalid_denominator",
      testId: "roic",
      reason,
      concepts: ["pre-tax income"],
    });
    return makeTest("roic", "Return on capital", "data_gap", null, reason, inputs, thresholds, [], policy);
  }
  if (investedCapital === null) {
    return gapTest(
      "roic",
      "Return on capital",
      "ROIC cannot be scored because invested capital could not be calculated",
      inputs,
      thresholds,
      policy,
      dataGaps,
      ["invested capital"],
    );
  }
  if (investedCapital <= minInvestedCapitalUsd) {
    const reason = totalAssetsAvailable
      ? `Invested capital is at or below ${policy.minInvestedCapitalPctOfAssets}% of total assets, so ROIC would be misleading`
      : "Invested capital is at or below zero and total assets are unavailable, so ROIC would be misleading";
    return makeTest(
      "roic",
      "Return on capital",
      "not_applicable",
      null,
      reason,
      inputs,
      thresholds,
      [],
      policy,
    );
  }

  const rawTaxRate = (taxExpense!.val! / pretaxIncome!.val!) * 100;
  const effectiveTaxRatePct = Math.min(
    policy.effectiveTaxRateMaxPct,
    Math.max(policy.effectiveTaxRateMinPct, rawTaxRate),
  );
  const nopat = operatingIncome!.val! * (1 - effectiveTaxRatePct / 100);
  const roicPct = (nopat / investedCapital) * 100;
  const debtFromReportedComponents =
    !balance.debtParts.some((part) => part.name === "reportedTotalDebt");
  inputs.push(
    addInput("effectiveTaxRate", effectiveTaxRatePct, "pct", periodOf(pretaxIncome)),
    addInput("nopat", usdCents(nopat), "usd_cents", periodOf(operatingIncome)),
    addInput("investedCapitalUsed", usdCents(investedCapital), "usd_cents", useAverage ? `${previous.date}/${balance.date}` : balance.date),
    addInput("roic", roicPct, "pct", periodOf(operatingIncome)),
  );
  const score = interpolateScore(roicPct, [
    [0, 0],
    [policy.minRoicPct, 50],
    [DOUBLING_ANCHOR_MULTIPLIER * policy.minRoicPct, 100],
  ]);
  return makeTest(
    "roic",
    "Return on capital",
    "scored",
    score,
    `${useAverage
      ? "ROIC uses average invested capital from the latest and prior-year balance sheets"
      : "ROIC uses the latest balance sheet because a complete prior-year balance sheet is unavailable"}${debtFromReportedComponents
      ? "; total debt is calculated from reported current and noncurrent amounts for the same balance-sheet date"
      : ""}`,
    inputs,
    thresholds,
    [],
    policy,
  );
}

function testStability(
  record: FundamentalsRecord | null,
  policy: KeelConfig["scorecard"],
  dataGaps: ScorecardDataGap[],
): ScorecardTestResult {
  const annual = annualEntries(entriesFor(record, NET_INCOME)).slice(0, policy.historyYears);
  const inputs = annual.map((entry, index) =>
    addInput(`annualNetIncome${index + 1}`, usdCents(entry.val ?? null), "usd_cents", entry.end ?? null, sourceOf(entry)),
  );
  const thresholds = [
    addThreshold("historyYears", policy.historyYears, "years", "scorecard.historyYears"),
    addThreshold("minAnnualObservations", policy.minAnnualObservations, "years", "scorecard.minAnnualObservations"),
    addThreshold("maxEarningsVariabilityHalf", policy.maxEarningsVariability / 2, "ratio", "scorecard.maxEarningsVariability / 2"),
    addThreshold("maxEarningsVariability", policy.maxEarningsVariability, "ratio", "scorecard.maxEarningsVariability"),
    addThreshold("maxEarningsVariabilityDouble", DOUBLING_ANCHOR_MULTIPLIER * policy.maxEarningsVariability, "ratio", "scorecard.maxEarningsVariability x 2"),
    addThreshold("lossYearPenaltyPoints", policy.lossYearPenaltyPoints, "score points", "scorecard.lossYearPenaltyPoints"),
  ];
  if (annual.length < policy.minAnnualObservations) {
    return gapTest(
      "stability",
      "Earnings stability",
      `Earnings stability needs at least ${policy.minAnnualObservations} annual observations; ${annual.length} are available`,
      inputs,
      thresholds,
      policy,
      dataGaps,
      conceptsNames(NET_INCOME),
    );
  }
  const values = annual.map((entry) => entry.val!);
  const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
  const meanAbsolute = values.reduce((sum, value) => sum + Math.abs(value), 0) / values.length;
  const lossYears = values.filter((value) => value < 0).length;
  const variability =
    meanAbsolute === 0
      ? 0
      : Math.sqrt(values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / values.length) /
        meanAbsolute;
  const baseScore = interpolateScore(variability, [
    [policy.maxEarningsVariability / 2, 100],
    [policy.maxEarningsVariability, 50],
    [DOUBLING_ANCHOR_MULTIPLIER * policy.maxEarningsVariability, 0],
  ]);
  const score =
    values.every((value) => value < 0)
      ? 0
      : roundScore(baseScore - lossYears * policy.lossYearPenaltyPoints);
  inputs.push(
    addInput("annualObservationCount", annual.length, "years"),
    addInput("variability", variability, "ratio"),
    addInput("lossYears", lossYears, "years"),
  );
  return makeTest(
    "stability",
    "Earnings stability",
    "scored",
    score,
    values.every((value) => value < 0)
      ? "Every annual observation is a loss, so the stability score is zero"
      : `Earnings variability is measured across ${annual.length} annual observations with a ${lossYears}-year loss penalty`,
    inputs,
    thresholds,
    [],
    policy,
  );
}

function testValuation(
  record: FundamentalsRecord | null,
  priceUsdCents: number | null,
  priceDate: string | null,
  priceStale: boolean,
  policy: KeelConfig["scorecard"],
  fitsPreferenceMaxPe: number,
  dataGaps: ScorecardDataGap[],
  asOf: string,
): ScorecardTestResult {
  const epsSelection = trailingInput(entriesFor(record, EPS), asOf);
  const eps = epsSelection.entry;
  const thresholds = [
    addThreshold("valuationExcellentPe", policy.valuationExcellentPe, "ratio", "scorecard.valuationExcellentPe"),
    addThreshold("fitsPreferenceMaxPe", fitsPreferenceMaxPe, "ratio", "classification.fitsPreferenceMaxPe"),
    addThreshold("maxPe", policy.maxPe, "ratio", "scorecard.maxPe"),
    addThreshold("doubleMaxPe", DOUBLING_ANCHOR_MULTIPLIER * policy.maxPe, "ratio", "scorecard.maxPe x 2"),
  ];
  const inputs = [
    addInput("price", priceUsdCents, "usd_cents", priceDate),
    addInput("priceFreshness", priceDate ? (priceStale ? "stale" : "fresh") : "unavailable", "state", priceDate),
    addInput("dilutedEps", eps?.val ?? null, "usd_per_share", periodOf(eps), sourceOf(eps)),
  ];

  dataGaps.push({
    code: "price_history_unavailable",
    testId: "valuation",
    reason: "Historical share prices are not stored, so past company P/E values cannot be compared",
    concepts: [],
  });
  if (eps && eps.val! <= 0) {
    return makeTest(
      "valuation",
      "Valuation",
      "not_applicable",
      null,
      "There is no trailing profit to value against",
      inputs,
      thresholds,
      [],
      policy,
    );
  }
  if (!eps || priceUsdCents === null || priceUsdCents <= 0) {
    const reason = !eps
      ? epsSelection.stale
        ? "Valuation cannot be scored because diluted EPS is older than the trailing twelve months"
        : "Valuation cannot be scored because diluted EPS is missing"
      : "Valuation cannot be scored because an imported share price is missing";
    return gapTest(
      "valuation",
      "Valuation",
      reason,
      inputs,
      thresholds,
      policy,
      dataGaps,
      !eps ? conceptsNames(EPS) : ["imported share price"],
      epsSelection.stale ? "stale_ttm_input" : undefined,
    );
  }

  const pe = trailingPe(priceUsdCents, eps.val!);
  inputs.push(addInput("trailingPe", pe, "ratio", periodOf(eps), priceDate));
  const score = interpolateScore(pe, [
    [policy.valuationExcellentPe, 100],
    [fitsPreferenceMaxPe, 70],
    [policy.maxPe, 40],
    [DOUBLING_ANCHOR_MULTIPLIER * policy.maxPe, 0],
  ]);
  return makeTest(
    "valuation",
    "Valuation",
    "scored",
    score,
    priceStale
      ? "Current trailing P/E uses a stale imported share price and is flagged accordingly"
      : "Current trailing P/E is scored against configured valuation anchors",
    inputs,
    thresholds,
    [],
    policy,
  );
}

function isPriceStale(priceDate: string | null, budgetDays: number, now: string): boolean {
  if (!priceDate) return true;
  const priceTime = Date.parse(`${priceDate}T00:00:00Z`);
  const nowTime = Date.parse(now);
  if (!Number.isFinite(priceTime) || !Number.isFinite(nowTime)) return true;
  return (nowTime - priceTime) / DAY_MS > budgetDays;
}

function scoreableTests(tests: ScorecardTestResult[]): ScorecardTestResult[] {
  return tests.filter((test) => test.status === "scored" && test.score !== null);
}

export function computeScorecard(input: ScorecardComputationInput): ScorecardResult {
  const policy = input.policy.scorecard;
  const ticker = input.ticker.trim().toUpperCase();
  const dataGaps: ScorecardDataGap[] = [];
  const record = input.fundamentals;

  if (
    input.instrumentType &&
    ["etf", "etf_gold", "money_market_fund", "bond_fund"].includes(input.instrumentType)
  ) {
    const reason = "This fund or cash-like holding has no company earnings of its own";
    const labels: Record<ScorecardTestId, string> = {
      debt: "Debt load",
      cash: "Cash generation",
      roic: "Return on capital",
      stability: "Earnings stability",
      valuation: "Valuation",
    };
    const testIds: ScorecardTestId[] = [
      "debt",
      "cash",
      "roic",
      "stability",
      "valuation",
    ];
    const tests: ScorecardTestResult[] = testIds.map((id) =>
      makeTest(
        id,
        labels[id],
        "not_applicable",
        null,
        reason,
        [],
        [],
        [],
        policy,
      ),
    );
    return buildResult(input, ticker, tests, dataGaps, 0, 0);
  }

  if (!record) {
    dataGaps.push({
      code: "fundamentals_unavailable",
      testId: "overall",
      reason: "No cached SEC filing record is available for this ticker",
      concepts: [],
    });
  } else if (record.isForeignFiler) {
    dataGaps.push({
      code: "foreign_filer_partial_evidence",
      testId: "overall",
      reason: "Foreign filings can provide partial evidence, so any unreported concepts remain data gaps",
      concepts: [],
    });
  }
  if (!record) {
    dataGaps.push({
      code: "price_history_unavailable",
      testId: "valuation",
      reason: "Historical share prices are not stored, so past company P/E values cannot be compared",
      concepts: [],
    });
  }

  const isFinancial = financialCompany(record?.sicCode ?? input.sicCode, policy);
  const tests: ScorecardTestResult[] = [
    isFinancial
      ? notApplicableFinancial("debt", "Debt load", policy)
      : testDebt(record, policy, dataGaps, input.now),
    isFinancial
      ? notApplicableFinancial("cash", "Cash generation", policy)
      : testCash(record, policy, dataGaps),
    isFinancial
      ? notApplicableFinancial("roic", "Return on capital", policy)
      : testRoic(record, policy, dataGaps, input.now),
    testStability(record, policy, dataGaps),
    testValuation(
      record,
      input.priceUsdCents,
      input.priceDate,
      isPriceStale(
        input.priceDate,
        input.policy.data.stalenessLimitDays.prices,
        input.now,
      ),
      policy,
      input.policy.classification.fitsPreferenceMaxPe,
      dataGaps,
      input.now,
    ),
  ];
  const annualObservationCount = tests
    .find((test) => test.id === "stability")
    ?.inputs.filter((item) => item.name.startsWith("annualNetIncome")).length ?? 0;
  return buildResult(input, ticker, tests, dataGaps, annualObservationCount, isFinancial ? 0 : undefined);
}

function buildResult(
  input: ScorecardComputationInput,
  ticker: string,
  tests: ScorecardTestResult[],
  dataGaps: ScorecardDataGap[],
  annualObservationCount: number,
  notApplicableConfidence?: number,
): ScorecardResult {
  const policy = input.policy.scorecard;
  const scored = scoreableTests(tests);
  const scoredWeight = scored.reduce(
    (sum, test) => sum + policy.testWeight[test.id],
    0,
  );
  const score =
    scored.length >= policy.minScoredTests && scoredWeight > 0
      ? roundScore(
          scored.reduce(
            (sum, test) => sum + test.score! * policy.testWeight[test.id],
            0,
          ) / scoredWeight,
        )
      : null;
  const allNotApplicable = tests.every((test) => test.status === "not_applicable");
  const status: ScorecardResultStatus = allNotApplicable
    ? "not_applicable"
    : score === null
      ? "data_gap"
      : "scored";
  if (score === null && !allNotApplicable) {
    dataGaps.push({
      code: "minimum_scored_tests_not_met",
      testId: "overall",
      reason: `An overall score needs ${policy.minScoredTests} scored tests; ${scored.length} are available`,
      concepts: [],
    });
  }

  const historyCoverage = Math.min(annualObservationCount, policy.historyYears) / policy.historyYears;
  const foreign = input.fundamentals?.isForeignFiler ?? false;
  const priceFreshness =
    input.priceUsdCents !== null &&
    !isPriceStale(input.priceDate, input.policy.data.stalenessLimitDays.prices, input.now)
      ? 1
      : 0;
  const fundamentalsFreshness =
    input.fundamentals &&
    !fundamentalsAreStale(
      input.fundamentals,
      input.policy.data.refreshCadenceDays.fundamentals,
      new Date(input.now),
    )
      ? 1
      : 0;
  const confidenceInputs: ScorecardConfidenceInputs = {
    testCoverage: scored.length / tests.length,
    scoredTestCount: scored.length,
    totalTestCount: tests.length,
    historyCoverage,
    annualObservationCount,
    historyYearsRequested: policy.historyYears,
    foreignFiler: foreign,
    foreignEvidence: foreign ? FOREIGN_EVIDENCE_FACTOR : 1,
    priceFreshness,
    priceFreshnessBudgetDays: input.policy.data.stalenessLimitDays.prices,
    fundamentalsFreshness: fundamentalsFreshness ? 1 : 0,
    fundamentalsFreshnessBudgetDays: input.policy.data.refreshCadenceDays.fundamentals,
    weights: policy.confidenceWeight,
  };
  const confidence =
    notApplicableConfidence ??
    Math.round(
      (
        confidenceInputs.testCoverage * policy.confidenceWeight.testCoverage +
        confidenceInputs.historyCoverage * policy.confidenceWeight.historyCoverage +
        confidenceInputs.foreignEvidence * policy.confidenceWeight.foreignEvidence +
        confidenceInputs.priceFreshness * policy.confidenceWeight.priceFreshness +
        confidenceInputs.fundamentalsFreshness * policy.confidenceWeight.fundamentalsFreshness
      ) *
        100,
    ) / 10_000;
  const periodsUsed = [...new Set(
    tests.flatMap((test) => test.inputs.map((item) => item.period).filter((period): period is string => !!period)),
  )].sort();
  const overallThresholds: ScorecardThreshold[] = [
    addThreshold("minScoredTests", policy.minScoredTests, "tests", "scorecard.minScoredTests"),
    ...tests.map((test) =>
      addThreshold(
        `${test.id}TestWeight`,
        policy.testWeight[test.id],
        "pct",
        `scorecard.testWeight.${test.id}`,
      ),
    ),
  ];
  const uniqueGaps = new Map<string, ScorecardDataGap>();
  for (const gap of dataGaps) {
    uniqueGaps.set(`${gap.code}|${gap.testId}|${gap.reason}`, gap);
  }
  return {
    ticker,
    status,
    computedAt: input.now,
    profileVersion: input.profileVersion,
    policyVersion: input.policyVersion,
    computationVersion: SCORECARD_COMPUTATION_VERSION,
    score,
    trafficLight: trafficLight(score, policy),
    confidence,
    confidenceInputs,
    overallThresholds,
    provenance: {
      ...input.provenance,
      fundamentalsFetchedAt: input.fundamentals?.fetchedAt ?? null,
      priceDate: input.priceDate,
      periodsUsed,
    },
    tests,
    dataGaps: [...uniqueGaps.values()],
  };
}
