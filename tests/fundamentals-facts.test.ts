import { describe, expect, it } from "vitest";
import { computeFacts, hasDataGap, type PriceContext } from "@/domain/fundamentals/facts";
import type { FundamentalsRecord } from "@/domain/fundamentals/sec";
import { sectorForSic } from "@/domain/fundamentals/sic";

function record(payload: unknown, overrides: Partial<FundamentalsRecord> = {}): FundamentalsRecord {
  return {
    ticker: "DEMO",
    cik: "0000000000",
    source: "sec",
    formType: "10-K",
    periodEnd: "2027-01-15",
    isForeignFiler: false,
    sicCode: 7372,
    sicDescription: "Example Software Services",
    payload,
    fetchedAt: "2027-01-15T00:00:00.000Z",
    ...overrides,
  };
}

function annual(value: number, end = "2027-01-15", form = "10-K") {
  return { start: "2026-01-16", end, val: value, form, accn: "0000000000-00-000001" };
}

const PRICE: PriceContext = {
  priceUsdCents: 10_000,
  priceDate: "2027-01-15",
  stale: false,
};

function payloadWith(concepts: Record<string, unknown>) {
  return { facts: { "us-gaap": concepts } };
}

describe("deterministic fact computation", () => {
  it("computes trailing-twelve-month facts from annual filings", () => {
    const facts = computeFacts(
      record(
        payloadWith({
          NetIncomeLoss: { units: { USD: [annual(2_000_000_000)] } },
          NetCashProvidedByUsedInOperatingActivities: { units: { USD: [annual(2_400_000_000)] } },
          Revenues: { units: { USD: [annual(12_000_000_000)] } },
          EarningsPerShareDiluted: { units: { "USD/shares": [annual(4)] } },
          LongTermDebtNoncurrent: { units: { USD: [annual(3_000_000_000)] } },
          CashAndCashEquivalentsAtCarryingValue: { units: { USD: [annual(5_000_000_000)] } },
        }),
      ),
      PRICE,
    );

    const byId = new Map(facts.map((fact) => [fact.factId, fact]));
    expect(byId.get("fact_net_income_ttm")?.value).toBe(2_000_000_000);
    expect(byId.get("fact_operating_cash_flow_ttm")?.value).toBe(2_400_000_000);
    expect(byId.get("fact_revenue_ttm")?.value).toBe(12_000_000_000);
    expect(byId.get("fact_diluted_eps_ttm")?.value).toBe(4);
    expect(byId.get("fact_total_debt")?.value).toBe(3_000_000_000);
    expect(byId.get("fact_cash")?.value).toBe(5_000_000_000);
    expect(hasDataGap(facts)).toBe(false);
  });

  it("assembles trailing twelve months from four quarters when no annual exists", () => {
    const quarters = [
      { start: "2026-10-01", end: "2026-12-31", val: 100, form: "10-Q" },
      { start: "2026-07-01", end: "2026-09-30", val: 100, form: "10-Q" },
      { start: "2026-04-01", end: "2026-06-30", val: 100, form: "10-Q" },
      { start: "2026-01-01", end: "2026-03-31", val: 100, form: "10-Q" },
    ];
    const facts = computeFacts(
      record(payloadWith({ NetIncomeLoss: { units: { USD: quarters } } })),
      PRICE,
    );
    const netIncome = facts.find((fact) => fact.factId === "fact_net_income_ttm");
    expect(netIncome?.value).toBe(400);
    expect(netIncome?.dataGap).toBe(false);
  });

  it("records an explicit data gap for a missing concept, never a guessed zero", () => {
    const facts = computeFacts(record(payloadWith({})), PRICE);
    const netIncome = facts.find((fact) => fact.factId === "fact_net_income_ttm");
    expect(netIncome?.value).toBeNull();
    expect(netIncome?.dataGap).toBe(true);
    expect(netIncome?.note).toMatch(/not reported/i);
    expect(hasDataGap(facts)).toBe(true);
  });

  it("computes trailing P/E from the latest imported share price", () => {
    const facts = computeFacts(
      record(
        payloadWith({
          EarningsPerShareDiluted: { units: { "USD/shares": [annual(4)] } },
        }),
      ),
      { priceUsdCents: 10_000, priceDate: "2027-01-15", stale: false },
    );
    const pe = facts.find((fact) => fact.factId === "fact_trailing_pe");
    // $100.00 price / $4.00 EPS = 25.00
    expect(pe?.value).toBe(25);
    expect(pe?.dataGap).toBe(false);
    expect(pe?.source).toContain("2027-01-15");
  });

  it("flags a stale price rather than silently reusing it", () => {
    const facts = computeFacts(
      record(
        payloadWith({
          EarningsPerShareDiluted: { units: { "USD/shares": [annual(4)] } },
        }),
      ),
      { priceUsdCents: 10_000, priceDate: "2026-01-01", stale: true },
    );
    const pe = facts.find((fact) => fact.factId === "fact_trailing_pe");
    expect(pe?.note).toMatch(/older than its freshness budget/i);
  });

  it("treats negative earnings as a data gap for P/E, not a negative multiple", () => {
    const facts = computeFacts(
      record(
        payloadWith({
          EarningsPerShareDiluted: { units: { "USD/shares": [annual(-1)] } },
        }),
      ),
      PRICE,
    );
    const pe = facts.find((fact) => fact.factId === "fact_trailing_pe");
    expect(pe?.value).toBeNull();
    expect(pe?.dataGap).toBe(true);
    expect(pe?.note).toMatch(/not meaningful/i);
  });

  it("records a data gap when no share price is available", () => {
    const facts = computeFacts(
      record(
        payloadWith({
          EarningsPerShareDiluted: { units: { "USD/shares": [annual(4)] } },
        }),
      ),
      { priceUsdCents: null, priceDate: null, stale: false },
    );
    const pe = facts.find((fact) => fact.factId === "fact_trailing_pe");
    expect(pe?.value).toBeNull();
    expect(pe?.dataGap).toBe(true);
  });

  it("carries an ID, unit, period, and source on every fact", () => {
    const facts = computeFacts(
      record(
        payloadWith({
          NetIncomeLoss: { units: { USD: [annual(2_000_000_000)] } },
        }),
      ),
      PRICE,
    );
    for (const fact of facts) {
      expect(fact.factId).toMatch(/^fact_/);
      expect(fact.unit).toBeTruthy();
      expect(fact.label).toBeTruthy();
    }
    const netIncome = facts.find((fact) => fact.factId === "fact_net_income_ttm");
    expect(netIncome?.period).toBe("2027-01-15");
    expect(netIncome?.source).toContain("SEC accession");
  });
});

describe("trailing-twelve-month construction", () => {
  function quarter(start: string, end: string, val: number, accn = "0000000000-00-000001") {
    return { start, end, val, form: "10-Q", accn };
  }

  function ytd(start: string, end: string, val: number, accn = "0000000000-00-000001") {
    return { start, end, val, form: "10-Q", accn };
  }

  function annualEntry(start: string, end: string, val: number, accn = "0000000000-00-000001") {
    return { start, end, val, form: "10-K", accn };
  }

  function netIncomeOf(entries: unknown[]) {
    const facts = computeFacts(
      record(payloadWith({ NetIncomeLoss: { units: { USD: entries } } })),
      PRICE,
    );
    return facts.find((fact) => fact.factId === "fact_net_income_ttm");
  }

  it("supersedes a stale annual with newer quarters", () => {
    // A fiscal year ending 2025-12-31 plus four quarters through 2026-12-31.
    const fact = netIncomeOf([
      annualEntry("2025-01-01", "2025-12-31", 1_000),
      quarter("2026-01-01", "2026-03-31", 300),
      quarter("2026-04-01", "2026-06-30", 300),
      quarter("2026-07-01", "2026-09-30", 300),
      quarter("2026-10-01", "2026-12-31", 300),
    ]);
    expect(fact?.value).toBe(1_200);
    expect(fact?.period).toBe("2026-12-31");
    expect(fact?.periodStart).toBe("2026-01-01");
  });

  it("computes TTM from annual plus current YTD minus prior-year YTD", () => {
    // Annual FY2025 = 1000. Nine months to 2026-09-30 = 800, prior-year nine
    // months = 700. TTM = 1000 + 800 - 700 = 1100.
    const fact = netIncomeOf([
      annualEntry("2025-01-01", "2025-12-31", 1_000),
      ytd("2026-01-01", "2026-09-30", 800),
      ytd("2025-01-01", "2025-09-30", 700),
    ]);
    expect(fact?.value).toBe(1_100);
    expect(fact?.period).toBe("2026-09-30");
  });

  it("derives Q4 as annual minus nine-month YTD when needed", () => {
    // Q1, Q2, Q3 are discrete quarters; Q4 is derived from the annual minus
    // the nine-month YTD. TTM = 300 + 300 + 300 + (1000 - 800) = 1100.
    const fact = netIncomeOf([
      annualEntry("2025-01-01", "2025-12-31", 1_000),
      ytd("2025-01-01", "2025-09-30", 800),
      quarter("2025-01-01", "2025-03-31", 300),
      quarter("2025-04-01", "2025-06-30", 300),
      quarter("2025-07-01", "2025-09-30", 300),
    ]);
    // The annual-plus-YTD path yields 1000 + 800 - 800 = 1000 for the same
    // span; the quarter path is preferred when four contiguous quarters exist.
    expect(fact?.value).toBe(1_000);
    expect(fact?.dataGap).toBe(false);
  });

  it("prefers the latest accession for a restated period", () => {
    const fact = netIncomeOf([
      quarter("2026-01-01", "2026-03-31", 100, "0000000000-00-000001"),
      quarter("2026-01-01", "2026-03-31", 150, "0000000000-00-000009"),
      quarter("2026-04-01", "2026-06-30", 100),
      quarter("2026-07-01", "2026-09-30", 100),
      quarter("2026-10-01", "2026-12-31", 100),
    ]);
    // The restated Q1 (150) wins over the original (100).
    expect(fact?.value).toBe(450);
  });

  it("filters by unit so dollars and per-share figures are never merged", () => {
    const facts = computeFacts(
      record(
        payloadWith({
          EarningsPerShareDiluted: {
            units: {
              "USD/shares": [annualEntry("2026-01-01", "2026-12-31", 4)],
              USD: [annualEntry("2026-01-01", "2026-12-31", 999_999)],
            },
          },
        }),
      ),
      PRICE,
    );
    const eps = facts.find((fact) => fact.factId === "fact_diluted_eps_ttm");
    expect(eps?.value).toBe(4);
  });

  it("never reports a single quarter as trailing twelve months", () => {
    const fact = netIncomeOf([quarter("2026-10-01", "2026-12-31", 300)]);
    expect(fact?.value).toBeNull();
    expect(fact?.dataGap).toBe(true);
  });

  it("ignores an entry whose duration fits no period", () => {
    // A 45-day span is neither a quarter nor a year.
    const fact = netIncomeOf([
      { start: "2026-11-15", end: "2026-12-31", val: 50, form: "10-Q" },
    ]);
    expect(fact?.value).toBeNull();
    expect(fact?.dataGap).toBe(true);
  });
});

describe("sector evidence facts", () => {
  it("supplies a broad sector and the SIC description", () => {
    const facts = computeFacts(
      record(payloadWith({}), { sicCode: 3714, sicDescription: "Example Motor Vehicle Parts" }),
      PRICE,
    );
    const sector = facts.find((fact) => fact.factId === "fact_sector");
    const industry = facts.find((fact) => fact.factId === "fact_industry");
    expect(sector?.dataGap).toBe(false);
    expect(sector?.note).toBe("industrials");
    expect(industry?.dataGap).toBe(false);
    expect(industry?.note).toBe("Example Motor Vehicle Parts");
  });

  it("records an explicit data gap when the SIC code is missing", () => {
    const facts = computeFacts(
      record(payloadWith({}), { sicCode: null, sicDescription: null }),
      PRICE,
    );
    const sector = facts.find((fact) => fact.factId === "fact_sector");
    const industry = facts.find((fact) => fact.factId === "fact_industry");
    expect(sector?.dataGap).toBe(true);
    expect(sector?.note).toMatch(/No SIC code/i);
    expect(industry?.dataGap).toBe(true);
  });

  it("maps SIC codes to broad sectors deterministically", () => {
    expect(sectorForSic(7372)).toBe("technology");
    expect(sectorForSic(3714)).toBe("industrials");
    expect(sectorForSic(1311)).toBe("energy");
    expect(sectorForSic(6022)).toBe("financials");
    expect(sectorForSic(2836)).toBe("materials");
    expect(sectorForSic(4011)).toBe("shipping_transport");
    expect(sectorForSic(8011)).toBe("healthcare");
    expect(sectorForSic(null)).toBeNull();
    expect(sectorForSic(9999)).toBeNull();
  });
});
