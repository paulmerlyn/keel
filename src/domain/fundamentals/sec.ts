import type { KeelDatabase } from "@/db/database";
import { CACHE_PRUNING_VERSION, pruneCompanyFacts } from "./prune";

/**
 * SEC EDGAR fundamentals fetch.
 *
 * No API key. SEC asks for a descriptive User-Agent and fair access well under
 * ten requests per second, so both come from configuration. Responses are
 * cached in SQLite with a fetched-at timestamp; the cache is auditable data,
 * not a Redis-style cache.
 *
 * Demo mode never calls SEC: it uses synthetic fundamentals only.
 */

export const SEC_TICKERS_URL = "https://www.sec.gov/files/company_tickers.json";
export const SEC_COMPANYFACTS_URL = "https://data.sec.gov/api/xbrl/companyfacts";
export const SEC_SUBMISSIONS_URL = "https://data.sec.gov/submissions";

export interface SecOptions {
  userAgent: string;
  rateLimitPerSecond: number;
  timeoutMs: number;
  fetchImpl?: typeof fetch;
  /** Injectable clock so tests do not sleep. */
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
}

export interface SecTickerEntry {
  cik: string;
  ticker: string;
  title: string;
}

export interface FundamentalsRecord {
  ticker: string;
  cik: string | null;
  source: "sec" | "demo";
  formType: string | null;
  periodEnd: string | null;
  isForeignFiler: boolean;
  /** SEC Standard Industrial Classification code, when the filer has one. */
  sicCode: number | null;
  /** SEC's plain-English SIC description, when available. */
  sicDescription: string | null;
  payload: unknown;
  fetchedAt: string;
  /** Pruning version of the cached payload; 0 means unpruned. */
  pruningVersion?: number;
}

/** A simple token-bucket rate limiter, one request at a time. */
export class RateLimiter {
  private lastRequestAt = 0;
  private hasRequested = false;
  private readonly minimumIntervalMs: number;
  private readonly now: () => number;
  private readonly sleep: (ms: number) => Promise<void>;

  constructor(perSecond: number, now: () => number, sleep: (ms: number) => Promise<void>) {
    this.minimumIntervalMs = perSecond > 0 ? 1000 / perSecond : 0;
    this.now = now;
    this.sleep = sleep;
  }

  async wait(): Promise<void> {
    const elapsed = this.now() - this.lastRequestAt;
    if (this.hasRequested && elapsed < this.minimumIntervalMs) {
      await this.sleep(this.minimumIntervalMs - elapsed);
    }
    this.lastRequestAt = this.now();
    this.hasRequested = true;
  }
}

export class SecFetchError extends Error {
  code: "SEC_UNAVAILABLE" | "SEC_NOT_FOUND" | "SEC_BAD_RESPONSE";
  constructor(code: SecFetchError["code"], message: string) {
    super(message);
    this.name = "SecFetchError";
    this.code = code;
  }
}

async function fetchJson(
  url: string,
  options: SecOptions,
  limiter: RateLimiter,
): Promise<unknown> {
  const fetchImpl = options.fetchImpl ?? fetch;
  await limiter.wait();
  let response: Response;
  try {
    response = await fetchImpl(url, {
      headers: {
        "User-Agent": options.userAgent,
        Accept: "application/json",
      },
      signal: AbortSignal.timeout(options.timeoutMs),
    });
  } catch {
    throw new SecFetchError(
      "SEC_UNAVAILABLE",
      "SEC EDGAR could not be reached, so fundamentals were not fetched.",
    );
  }
  if (response.status === 404) {
    throw new SecFetchError("SEC_NOT_FOUND", "SEC EDGAR has no record for this ticker.");
  }
  if (!response.ok) {
    throw new SecFetchError(
      "SEC_UNAVAILABLE",
      `SEC EDGAR returned HTTP ${response.status}.`,
    );
  }
  try {
    return (await response.json()) as unknown;
  } catch {
    throw new SecFetchError("SEC_BAD_RESPONSE", "SEC EDGAR returned an unreadable response.");
  }
}

/** Resolve a ticker to a zero-padded CIK using SEC's public ticker file. */
export async function resolveCik(
  ticker: string,
  options: SecOptions,
): Promise<SecTickerEntry | null> {
  const limiter = new RateLimiter(
    options.rateLimitPerSecond,
    options.now ?? Date.now,
    options.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms))),
  );
  const payload = await fetchJson(SEC_TICKERS_URL, options, limiter);
  const entries = Object.values(payload as Record<string, unknown>);
  const wanted = ticker.trim().toUpperCase();
  for (const entry of entries) {
    const record = entry as { cik_str?: number; ticker?: string; title?: string };
    if (record.ticker?.toUpperCase() === wanted) {
      return {
        cik: String(record.cik_str ?? "").padStart(10, "0"),
        ticker: wanted,
        title: record.title ?? wanted,
      };
    }
  }
  return null;
}

/**
 * Fetch companyfacts XBRL for a ticker and cache it. Returns null when SEC has
 * no record, so the caller can degrade to a data gap rather than guess.
 */
export async function fetchFundamentals(
  database: KeelDatabase,
  ticker: string,
  options: SecOptions,
): Promise<FundamentalsRecord | null> {
  const entry = await resolveCik(ticker, options);
  if (!entry) return null;

  const limiter = new RateLimiter(
    options.rateLimitPerSecond,
    options.now ?? Date.now,
    options.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms))),
  );
  const payload = await fetchJson(
    `${SEC_COMPANYFACTS_URL}/CIK${entry.cik}.json`,
    options,
    limiter,
  );

  // The submissions file carries the SIC code and description. A missing or
  // unreadable submissions file is a data gap, not a reason to fail the fetch.
  let sicCode: number | null = null;
  let sicDescription: string | null = null;
  try {
    const submissions = await fetchJson(
      `${SEC_SUBMISSIONS_URL}/CIK${entry.cik}.json`,
      options,
      limiter,
    );
    const parsed = parseSubmissions(submissions);
    sicCode = parsed.sicCode;
    sicDescription = parsed.sicDescription;
  } catch {
    // Leave the SIC fields null so the sector fact is an explicit data gap.
  }

  const record = parseCompanyFacts(ticker, entry.cik, payload, sicCode, sicDescription);
  const now = new Date().toISOString();
  // Store a pruned, versioned payload rather than the full companyfacts blob.
  const pruned = pruneCompanyFacts(record.payload);
  database.db
    .prepare(
      `INSERT INTO fundamentals(ticker, cik, source, form_type, period_end, is_foreign_filer,
        sic_code, sic_description, payload_json, fetched_at, created_at, pruning_version)
       VALUES (?, ?, 'sec', ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(ticker) DO UPDATE SET
         cik = excluded.cik, source = excluded.source, form_type = excluded.form_type,
         period_end = excluded.period_end, is_foreign_filer = excluded.is_foreign_filer,
         sic_code = excluded.sic_code, sic_description = excluded.sic_description,
         payload_json = excluded.payload_json, fetched_at = excluded.fetched_at,
         pruning_version = excluded.pruning_version`,
    )
    .run(
      record.ticker,
      record.cik,
      record.formType,
      record.periodEnd,
      record.isForeignFiler ? 1 : 0,
      record.sicCode,
      record.sicDescription,
      JSON.stringify(pruned),
      record.fetchedAt,
      now,
      CACHE_PRUNING_VERSION,
    );
  return record;
}

/**
 * Read the SIC code and description out of an SEC submissions file.
 *
 * Returns nulls when the file has no SIC, so the caller records a data gap
 * rather than guessing a sector.
 */
export function parseSubmissions(payload: unknown): {
  sicCode: number | null;
  sicDescription: string | null;
} {
  const record = payload as { sic?: unknown; sicDescription?: unknown } | null;
  const rawSic = record?.sic;
  const sicCode =
    typeof rawSic === "number"
      ? rawSic
      : typeof rawSic === "string" && rawSic.trim() !== ""
        ? Number(rawSic)
        : null;
  const description =
    typeof record?.sicDescription === "string" && record.sicDescription.trim() !== ""
      ? record.sicDescription.trim()
      : null;
  return {
    sicCode: sicCode !== null && Number.isFinite(sicCode) ? sicCode : null,
    sicDescription: description,
  };
}

/**
 * Read the latest annual or quarterly filing metadata out of companyfacts.
 * Foreign filers (20-F/40-F) are flagged so classification degrades to a data
 * gap and review rather than guessing from partial evidence.
 */
export function parseCompanyFacts(
  ticker: string,
  cik: string,
  payload: unknown,
  sicCode: number | null = null,
  sicDescription: string | null = null,
): FundamentalsRecord {
  const facts = (payload as { facts?: Record<string, Record<string, unknown>> })?.facts ?? {};
  const usGaap = (facts["us-gaap"] ?? {}) as Record<string, unknown>;
  const dei = (facts["dei"] ?? {}) as Record<string, unknown>;

  const formTypes = new Set<string>();
  let periodEnd: string | null = null;
  for (const concept of Object.values(usGaap)) {
    const units = (concept as { units?: Record<string, unknown[]> })?.units ?? {};
    for (const entries of Object.values(units)) {
      for (const entry of entries as Array<{ form?: string; end?: string }>) {
        if (entry.form) formTypes.add(entry.form);
        if (entry.end && (!periodEnd || entry.end > periodEnd)) periodEnd = entry.end;
      }
    }
  }
  for (const concept of Object.values(dei)) {
    const units = (concept as { units?: Record<string, unknown[]> })?.units ?? {};
    for (const entries of Object.values(units)) {
      for (const entry of entries as Array<{ form?: string; end?: string }>) {
        if (entry.form) formTypes.add(entry.form);
        if (entry.end && (!periodEnd || entry.end > periodEnd)) periodEnd = entry.end;
      }
    }
  }

  const isForeignFiler = formTypes.has("20-F") || formTypes.has("40-F");
  const formType = isForeignFiler
    ? formTypes.has("20-F")
      ? "20-F"
      : "40-F"
    : formTypes.has("10-K")
      ? "10-K"
      : formTypes.has("10-Q")
        ? "10-Q"
        : null;

  return {
    ticker: ticker.trim().toUpperCase(),
    cik,
    source: "sec",
    formType,
    periodEnd,
    isForeignFiler,
    sicCode,
    sicDescription,
    payload,
    fetchedAt: new Date().toISOString(),
  };
}

export function readCachedFundamentals(
  database: KeelDatabase,
  ticker: string,
): FundamentalsRecord | null {
  const row = database.db
    .prepare(
      `SELECT ticker, cik, source, form_type, period_end, is_foreign_filer,
              sic_code, sic_description, payload_json, fetched_at, pruning_version
       FROM fundamentals WHERE ticker = ?`,
    )
    .get(ticker.trim().toUpperCase()) as
    | {
        ticker: string;
        cik: string | null;
        source: "sec" | "demo";
        form_type: string | null;
        period_end: string | null;
        is_foreign_filer: number;
        sic_code: number | null;
        sic_description: string | null;
        payload_json: string;
        fetched_at: string;
        pruning_version: number;
      }
    | undefined;
  if (!row) return null;
  return {
    ticker: row.ticker,
    cik: row.cik,
    source: row.source,
    formType: row.form_type,
    periodEnd: row.period_end,
    isForeignFiler: row.is_foreign_filer === 1,
    sicCode: row.sic_code,
    sicDescription: row.sic_description,
    payload: JSON.parse(row.payload_json) as unknown,
    fetchedAt: row.fetched_at,
    pruningVersion: row.pruning_version,
  };
}

/** True when the cached fundamentals are older than the freshness budget. */
export function fundamentalsAreStale(
  record: FundamentalsRecord,
  budgetDays: number,
  now: Date = new Date(),
): boolean {
  if (
    record.source === "sec" &&
    (record.pruningVersion ?? 0) !== CACHE_PRUNING_VERSION
  ) {
    return true;
  }
  const fetchedAt = new Date(record.fetchedAt).getTime();
  if (Number.isNaN(fetchedAt)) return true;
  const ageDays = (now.getTime() - fetchedAt) / 86_400_000;
  return ageDays > budgetDays;
}
