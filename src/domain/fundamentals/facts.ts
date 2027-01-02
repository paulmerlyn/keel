import type { KeelDatabase } from "@/db/database";
import type { FundamentalsRecord } from "./sec";
import { sectorForSic } from "./sic";

/**
 * Deterministic fact computation.
 *
 * Every number AI-1 sees is computed here from cached XBRL. A missing or
 * ambiguous concept produces an explicit data-gap fact, never a guessed zero.
 * The model never does arithmetic; it only reads these facts.
 */

export type FactUnit = "usd" | "usd_cents" | "ratio" | "pct" | "shares" | "text";

export interface ComputedFact {
  factId: string;
  label: string;
  /** Numeric value, or null when the fact is a data gap. */
  value: number | null;
  unit: FactUnit;
  /** Period the fact covers, or null when unknown. */
  period: string | null;
  /** Start of the period the fact covers, when the concept has a duration. */
  periodStart?: string | null;
  /** Source filing reference, or null when the fact is a data gap. */
  source: string | null;
  /** True when the concept was missing or ambiguous. */
  dataGap: boolean;
  /** Plain-English note, used for data gaps and for the review page. */
  note?: string;
}

export interface XbrlEntry {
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

export function conceptEntries(
  payload: unknown,
  taxonomy: "us-gaap" | "ifrs-full" | "dei",
  concept: string,
  unitName: string,
): XbrlEntry[] {
  const facts = (payload as { facts?: Record<string, Record<string, XbrlConcept>> })?.facts;
  const bucket = facts?.[taxonomy]?.[concept];
  if (!bucket?.units) return [];
  const entries = bucket.units[unitName];
  return Array.isArray(entries) ? entries : [];
}

const DAY_MS = 86_400_000;

function daysBetween(start: string, end: string): number | null {
  const startMs = Date.parse(start);
  const endMs = Date.parse(end);
  if (Number.isNaN(startMs) || Number.isNaN(endMs)) return null;
  return Math.round((endMs - startMs) / DAY_MS);
}

function addDays(date: string, days: number): string {
  const ms = Date.parse(date);
  if (Number.isNaN(ms)) return date;
  return new Date(ms + days * DAY_MS).toISOString().slice(0, 10);
}

type PeriodKind = "quarter" | "ytd" | "annual";

/**
 * Classify an entry by how long its period covers.
 *
 * A quarter is roughly 80 to 100 days, an annual period roughly 300 to 400
 * days, and anything between is a year-to-date span. An entry whose duration
 * fits none of these is ignored rather than guessed at.
 */
function periodKind(entry: XbrlEntry): PeriodKind | null {
  if (!entry.start || !entry.end) return null;
  const days = daysBetween(entry.start, entry.end);
  if (days === null) return null;
  if (days >= 80 && days <= 100) return "quarter";
  if (days >= 300 && days <= 400) return "annual";
  if (days > 100 && days < 300) return "ytd";
  return null;
}

/** For the same period, the latest filing or accession wins. */
function dedupeByPeriod(entries: XbrlEntry[]): XbrlEntry[] {
  const byPeriod = new Map<string, XbrlEntry>();
  for (const entry of entries) {
    if (!entry.start || !entry.end) continue;
    const key = `${entry.start}|${entry.end}`;
    const existing = byPeriod.get(key);
    if (!existing || (entry.accn ?? "") > (existing.accn ?? "")) {
      byPeriod.set(key, entry);
    }
  }
  return [...byPeriod.values()];
}

function byEndDesc(left: XbrlEntry, right: XbrlEntry): number {
  return (right.end ?? "").localeCompare(left.end ?? "");
}

/** True when each period starts the day after the previous one ends. */
function contiguous(window: XbrlEntry[]): boolean {
  for (let index = 0; index < window.length - 1; index += 1) {
    const later = window[index]!;
    const earlier = window[index + 1]!;
    if (!later.start || !earlier.end) return false;
    const gap = daysBetween(earlier.end, later.start);
    if (gap === null || gap > 1) return false;
  }
  return true;
}

/** Sum of four contiguous discrete quarters, when the data supports it. */
function ttmFromQuarters(usable: XbrlEntry[]): XbrlEntry | null {
  const quarters = usable.filter((entry) => periodKind(entry) === "quarter").sort(byEndDesc);
  for (let index = 0; index + 4 <= quarters.length; index += 1) {
    const window = quarters.slice(index, index + 4);
    if (!contiguous(window)) continue;
    return {
      start: window[3]!.start,
      end: window[0]!.end,
      val: window.reduce((sum, entry) => sum + (entry.val ?? 0), 0),
      form: window[0]!.form,
      accn: window[0]!.accn,
    };
  }
  return null;
}

/**
 * Latest annual plus the current year-to-date span minus the prior-year
 * year-to-date span for the same fiscal period.
 */
function ttmFromAnnualAndYtd(usable: XbrlEntry[]): XbrlEntry | null {
  const annuals = usable.filter((entry) => periodKind(entry) === "annual").sort(byEndDesc);
  const ytds = usable.filter((entry) => periodKind(entry) === "ytd");

  for (const annual of annuals) {
    if (!annual.end) continue;
    const current = ytds
      .filter((entry) => entry.start && daysBetween(annual.end!, entry.start) === 1)
      .sort(byEndDesc)[0];
    if (!current?.start || !current.end) continue;

    const currentStart = current.start;
    const currentEnd = current.end;
    const currentSpan = daysBetween(currentStart, currentEnd);
    const prior = ytds.find((entry) => {
      if (!entry.start || !entry.end) return false;
      if (daysBetween(entry.start, entry.end) !== currentSpan) return false;
      const offset = daysBetween(entry.end, currentEnd);
      return offset !== null && offset >= 360 && offset <= 370;
    });
    if (!prior) continue;

    return {
      start: addDays(currentEnd, -365),
      end: currentEnd,
      val: (annual.val ?? 0) + (current.val ?? 0) - (prior.val ?? 0),
      form: current.form,
      accn: current.accn,
    };
  }
  return null;
}

/**
 * Trailing-twelve-month value for a flow concept.
 *
 * Uses four contiguous discrete quarters when the data supports it, otherwise
 * the latest annual plus the current year-to-date span minus the prior-year
 * year-to-date span. When neither is available the latest annual is the best
 * honest answer, and its period is recorded so the age is visible. Returns null
 * when there is no usable entry at all, so the caller records a data gap
 * instead of inventing a number.
 */
export function trailingTwelveMonths(entries: XbrlEntry[]): XbrlEntry | null {
  const usable = dedupeByPeriod(entries.filter((entry) => periodKind(entry) !== null));
  if (usable.length === 0) return null;

  const latestAnnual = usable
    .filter((entry) => periodKind(entry) === "annual")
    .sort(byEndDesc)[0];

  const candidates = [ttmFromQuarters(usable), ttmFromAnnualAndYtd(usable), latestAnnual].filter(
    (entry): entry is XbrlEntry => entry !== null && entry !== undefined,
  );
  if (candidates.length === 0) return null;
  candidates.sort(byEndDesc);
  return candidates[0]!;
}

/** Latest point-in-time entry by period end. */
export function latestEntry(entries: XbrlEntry[]): XbrlEntry | null {
  const usable = entries.filter((entry) => entry.end);
  if (usable.length === 0) return null;
  return [...usable].sort(byEndDesc)[0] ?? null;
}

/** Annual observations ordered newest first, with one filing per period end. */
export function annualEntries(entries: XbrlEntry[]): XbrlEntry[] {
  const byEnd = new Map<string, XbrlEntry>();
  for (const entry of entries.filter((item) => periodKind(item) === "annual")) {
    if (!entry.end) continue;
    const current = byEnd.get(entry.end);
    if (!current || (entry.accn ?? "").localeCompare(current.accn ?? "") > 0) {
      byEnd.set(entry.end, entry);
    }
  }
  return [...byEnd.values()].sort(byEndDesc);
}

/** Shared deterministic trailing P/E arithmetic for facts and scorecards. */
export function trailingPe(priceUsdCents: number, dilutedEps: number): number {
  return Math.round(((priceUsdCents / 100) / dilutedEps) * 100) / 100;
}

function gap(factId: string, label: string, note: string): ComputedFact {
  return {
    factId,
    label,
    value: null,
    unit: "usd",
    period: null,
    source: null,
    dataGap: true,
    note,
  };
}

function fromEntry(
  factId: string,
  label: string,
  entry: XbrlEntry | null,
  unit: FactUnit,
  missingNote: string,
): ComputedFact {
  if (!entry || entry.val === undefined || entry.val === null) {
    return gap(factId, label, missingNote);
  }
  return {
    factId,
    label,
    value: entry.val,
    unit,
    period: entry.end ?? null,
    periodStart: entry.start ?? null,
    source: entry.accn ? `SEC accession ${entry.accn}` : entry.form ?? null,
    dataGap: false,
  };
}

export interface PriceContext {
  priceUsdCents: number | null;
  priceDate: string | null;
  stale: boolean;
}

/**
 * Compute the AI-1 input facts from cached XBRL and the latest imported price.
 * Every fact carries an ID, value, unit, period, and source filing reference.
 */
export function computeFacts(
  record: FundamentalsRecord,
  price: PriceContext,
): ComputedFact[] {
  const payload = record.payload;
  const facts: ComputedFact[] = [];

  const netIncome = trailingTwelveMonths(
    conceptEntries(payload, "us-gaap", "NetIncomeLoss", "USD"),
  );
  facts.push(
    fromEntry(
      "fact_net_income_ttm",
      "trailing-twelve-month net income",
      netIncome,
      "usd",
      "Net income was not reported in a usable period, so profitability is unknown.",
    ),
  );

  const operatingCashFlow = trailingTwelveMonths(
    conceptEntries(payload, "us-gaap", "NetCashProvidedByUsedInOperatingActivities", "USD"),
  );
  facts.push(
    fromEntry(
      "fact_operating_cash_flow_ttm",
      "trailing-twelve-month operating cash flow",
      operatingCashFlow,
      "usd",
      "Operating cash flow was not reported in a usable period.",
    ),
  );

  const revenue = trailingTwelveMonths(
    conceptEntries(payload, "us-gaap", "Revenues", "USD").length > 0
      ? conceptEntries(payload, "us-gaap", "Revenues", "USD")
      : conceptEntries(
          payload,
          "us-gaap",
          "RevenueFromContractWithCustomerExcludingAssessedTax",
          "USD",
        ),
  );
  facts.push(
    fromEntry(
      "fact_revenue_ttm",
      "trailing-twelve-month revenue",
      revenue,
      "usd",
      "Revenue was not reported in a usable period.",
    ),
  );

  const dilutedEps = trailingTwelveMonths(
    conceptEntries(payload, "us-gaap", "EarningsPerShareDiluted", "USD/shares"),
  );
  facts.push(
    fromEntry(
      "fact_diluted_eps_ttm",
      "trailing-twelve-month diluted EPS",
      dilutedEps,
      "ratio",
      "Diluted EPS was not reported in a usable period.",
    ),
  );

  const totalDebt = latestEntry(
    conceptEntries(payload, "us-gaap", "LongTermDebtNoncurrent", "USD"),
  );
  facts.push(
    fromEntry(
      "fact_total_debt",
      "total debt",
      totalDebt,
      "usd",
      "Total debt was not reported.",
    ),
  );

  const cash = latestEntry(
    conceptEntries(payload, "us-gaap", "CashAndCashEquivalentsAtCarryingValue", "USD"),
  );
  facts.push(
    fromEntry(
      "fact_cash",
      "cash and cash equivalents",
      cash,
      "usd",
      "Cash was not reported.",
    ),
  );

  // Trailing P/E uses the latest imported share price. A stale price is
  // flagged, never silently reused.
  const eps = dilutedEps?.val ?? null;
  if (eps === null || eps <= 0) {
    facts.push({
      factId: "fact_trailing_pe",
      label: "trailing price-to-earnings",
      value: null,
      unit: "ratio",
      period: dilutedEps?.end ?? null,
      source: null,
      dataGap: true,
      note:
        eps === null
          ? "Diluted EPS is unavailable, so trailing P/E cannot be computed."
          : "Diluted EPS is zero or negative, so trailing P/E is not meaningful.",
    });
  } else if (price.priceUsdCents === null) {
    facts.push({
      factId: "fact_trailing_pe",
      label: "trailing price-to-earnings",
      value: null,
      unit: "ratio",
      period: dilutedEps?.end ?? null,
      source: null,
      dataGap: true,
      note: "No imported share price is available, so trailing P/E cannot be computed.",
    });
  } else {
    facts.push({
      factId: "fact_trailing_pe",
      label: "trailing price-to-earnings",
      value: trailingPe(price.priceUsdCents, eps),
      unit: "ratio",
      period: dilutedEps?.end ?? null,
      source: price.priceDate
        ? `price as of ${price.priceDate}`
        : "imported share price",
      dataGap: false,
      ...(price.stale
        ? { note: "The share price used is older than its freshness budget." }
        : {}),
    });
  }

  // Sector evidence. The broad sector is derived deterministically from the
  // SEC's SIC code; the SIC description is the filing's own words. A missing
  // SIC is an explicit data gap, never a guessed sector.
  const sector = sectorForSic(record.sicCode);
  if (sector === null) {
    facts.push({
      factId: "fact_sector",
      label: "broad sector",
      value: null,
      unit: "text",
      period: null,
      source: null,
      dataGap: true,
      note:
        record.sicCode === null
          ? "No SIC code is available for this filer, so the sector is unknown."
          : "The SIC code does not map to a known sector, so the sector is unknown.",
    });
  } else {
    facts.push({
      factId: "fact_sector",
      label: "broad sector",
      value: null,
      unit: "text",
      period: null,
      source: `SEC SIC ${record.sicCode}`,
      dataGap: false,
      note: sector,
    });
  }

  if (record.sicDescription === null) {
    facts.push({
      factId: "fact_industry",
      label: "industry description",
      value: null,
      unit: "text",
      period: null,
      source: null,
      dataGap: true,
      note: "No SIC description is available for this filer, so the industry is unknown.",
    });
  } else {
    facts.push({
      factId: "fact_industry",
      label: "industry description",
      value: null,
      unit: "text",
      period: null,
      source: `SEC SIC ${record.sicCode ?? "unknown"}`,
      dataGap: false,
      note: record.sicDescription,
    });
  }

  return facts;
}

/** True when any fact is a data gap, which forces review. */
export function hasDataGap(facts: ComputedFact[]): boolean {
  return facts.some((fact) => fact.dataGap);
}

/** The latest imported share price for a ticker, with its date. */
export function latestPrice(
  database: KeelDatabase,
  datasetId: string,
  ticker: string,
): { priceUsdCents: number | null; priceDate: string | null } {
  const row = database.db
    .prepare(
      `SELECT p.price_usd_microdollars AS micros, p.as_of_date AS as_of_date
       FROM positions p
       JOIN imports im ON im.import_id = p.import_id
       WHERE p.dataset_id = ? AND p.ticker = ? AND im.status = 'committed'
         AND p.price_usd_microdollars IS NOT NULL
       ORDER BY p.as_of_date DESC, p.created_at DESC LIMIT 1`,
    )
    .get(datasetId, ticker.trim().toUpperCase()) as
    | { micros: number; as_of_date: string }
    | undefined;
  if (!row) return { priceUsdCents: null, priceDate: null };
  return {
    priceUsdCents: Math.round(row.micros / 10_000),
    priceDate: row.as_of_date,
  };
}
