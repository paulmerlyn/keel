import { describe, expect, it } from "vitest";
import { openKeelDatabase } from "@/db/database";
import {
  fundamentalsAreStale,
  parseCompanyFacts,
  RateLimiter,
  readCachedFundamentals,
  resolveCik,
  SecFetchError,
} from "@/domain/fundamentals/sec";
import { CACHE_PRUNING_VERSION } from "@/domain/fundamentals/prune";

const TICKERS_PAYLOAD = {
  "0": { cik_str: 1234567, ticker: "DEMO", title: "Example Demo Company" },
  "1": { cik_str: 7654321, ticker: "OTHER", title: "Example Other Company" },
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

const OPTIONS = {
  userAgent: "Keel test (contact: test@example.invalid)",
  rateLimitPerSecond: 5,
  timeoutMs: 5000,
  now: () => 0,
  sleep: async () => {},
};

describe("SEC ticker resolution", () => {
  it("resolves a ticker to a zero-padded CIK", async () => {
    const entry = await resolveCik("DEMO", {
      ...OPTIONS,
      fetchImpl: (async () => jsonResponse(TICKERS_PAYLOAD)) as unknown as typeof fetch,
    });
    expect(entry?.cik).toBe("0001234567");
    expect(entry?.ticker).toBe("DEMO");
  });

  it("returns null when SEC has no record for the ticker", async () => {
    const entry = await resolveCik("UNKNOWN", {
      ...OPTIONS,
      fetchImpl: (async () => jsonResponse(TICKERS_PAYLOAD)) as unknown as typeof fetch,
    });
    expect(entry).toBeNull();
  });

  it("sends the configured User-Agent", async () => {
    let sentAgent = "";
    await resolveCik("DEMO", {
      ...OPTIONS,
      fetchImpl: (async (_url: string, init?: RequestInit) => {
        sentAgent = String((init?.headers as Record<string, string>)["User-Agent"]);
        return jsonResponse(TICKERS_PAYLOAD);
      }) as unknown as typeof fetch,
    });
    expect(sentAgent).toBe(OPTIONS.userAgent);
  });

  it("reports SEC unavailability as a typed error", async () => {
    await expect(
      resolveCik("DEMO", {
        ...OPTIONS,
        fetchImpl: (async () => {
          throw new Error("ECONNREFUSED");
        }) as unknown as typeof fetch,
      }),
    ).rejects.toBeInstanceOf(SecFetchError);
  });
});

describe("SEC rate limiting", () => {
  it("waits between requests so the rate stays under the ceiling", async () => {
    let clock = 0;
    const sleeps: number[] = [];
    const limiter = new RateLimiter(
      5,
      () => clock,
      async (ms) => {
        sleeps.push(ms);
        clock += ms;
      },
    );
    await limiter.wait();
    clock += 10;
    await limiter.wait();
    // 5 per second means a 200 ms minimum interval; 10 ms elapsed, so 190 ms wait.
    expect(sleeps).toEqual([190]);
  });
});

describe("companyfacts parsing", () => {
  it("flags a foreign filer from a 20-F form type", () => {
    const record = parseCompanyFacts("DEMO", "0001234567", {
      facts: {
        "us-gaap": {
          NetIncomeLoss: {
            units: { USD: [{ end: "2027-01-15", val: 100, form: "20-F" }] },
          },
        },
      },
    });
    expect(record.isForeignFiler).toBe(true);
    expect(record.formType).toBe("20-F");
  });

  it("reads the latest period end and a domestic form type", () => {
    const record = parseCompanyFacts("DEMO", "0001234567", {
      facts: {
        "us-gaap": {
          NetIncomeLoss: {
            units: {
              USD: [
                { end: "2026-01-15", val: 100, form: "10-K" },
                { end: "2027-01-15", val: 200, form: "10-K" },
              ],
            },
          },
        },
      },
    });
    expect(record.isForeignFiler).toBe(false);
    expect(record.formType).toBe("10-K");
    expect(record.periodEnd).toBe("2027-01-15");
  });
});

describe("fundamentals cache", () => {
  it("round-trips a cached record", async () => {
    const database = await openKeelDatabase({ filename: ":memory:", dataSource: "real" });
    const now = new Date().toISOString();
    database.db
      .prepare(
        `INSERT OR IGNORE INTO instruments(ticker, name, instrument_type, cik, exchange, currency, themes_json, sector, created_at, updated_at)
         VALUES ('DEMO', 'Example Company', 'us_operating_company', NULL, NULL, 'USD', '[]', NULL, ?, ?)`,
      )
      .run(now, now);
    database.db
      .prepare(
        `INSERT INTO fundamentals(ticker, cik, source, form_type, period_end, is_foreign_filer,
          payload_json, fetched_at, created_at)
         VALUES ('DEMO', '0001234567', 'sec', '10-K', '2027-01-15', 0, '{}', ?, ?)`,
      )
      .run(now, now);

    const record = readCachedFundamentals(database, "DEMO");
    expect(record?.cik).toBe("0001234567");
    expect(record?.source).toBe("sec");
    expect(record?.isForeignFiler).toBe(false);
    database.close();
  });

  it("reports stale fundamentals past the freshness budget", () => {
    const record = {
      ticker: "DEMO",
      cik: "0001234567",
      source: "sec" as const,
      formType: "10-K",
      periodEnd: "2027-01-15",
      isForeignFiler: false,
      sicCode: 7372,
      sicDescription: "Example Software Services",
      payload: {},
      fetchedAt: "2027-01-01T00:00:00.000Z",
      pruningVersion: CACHE_PRUNING_VERSION,
    };
    expect(fundamentalsAreStale(record, 7, new Date("2027-01-20T00:00:00.000Z"))).toBe(true);
    expect(fundamentalsAreStale(record, 7, new Date("2027-01-03T00:00:00.000Z"))).toBe(false);
  });

  it("treats fundamentals from an older pruning version as stale", () => {
    const record = {
      ticker: "SYNTH",
      cik: "0000000000",
      source: "sec" as const,
      formType: "10-K",
      periodEnd: "2027-01-15",
      isForeignFiler: false,
      sicCode: 7372,
      sicDescription: "Example Software Services",
      payload: {},
      fetchedAt: "2027-01-19T00:00:00.000Z",
      pruningVersion: CACHE_PRUNING_VERSION - 1,
    };
    expect(fundamentalsAreStale(record, 365, new Date("2027-01-20T00:00:00.000Z"))).toBe(true);
  });
});
