import type { KeelDatabase } from "@/db/database";
import { CACHE_PRUNING_VERSION } from "./prune";

/**
 * Synthetic demo fundamentals.
 *
 * Demo mode never calls SEC. These payloads are invented, with round numbers
 * and generic names, and are shaped like companyfacts XBRL so the same fact
 * computation runs on them as on real filings.
 */

interface DemoCompany {
  /** Trailing-twelve-month net income in USD. */
  netIncome: number;
  operatingCashFlow: number;
  revenue: number;
  dilutedEps: number;
  totalDebt: number;
  cash: number;
  /** Invented SIC code and description, so the sector fact is synthetic too. */
  sicCode: number;
  sicDescription: string;
}

/** Round, obviously invented figures keyed by demo ticker. */
const DEMO_COMPANIES: Record<string, DemoCompany> = {
  DEMO_EXAMPLE_COMPAN_A: {
    netIncome: 2_000_000_000,
    operatingCashFlow: 2_400_000_000,
    revenue: 12_000_000_000,
    dilutedEps: 4,
    totalDebt: 3_000_000_000,
    cash: 5_000_000_000,
    sicCode: 7372,
    sicDescription: "Example Software Services",
  },
  DEMO_EXAMPLE_COMPAN_B: {
    netIncome: 1_500_000_000,
    operatingCashFlow: 1_800_000_000,
    revenue: 9_000_000_000,
    dilutedEps: 3,
    totalDebt: 2_000_000_000,
    cash: 4_000_000_000,
    sicCode: 3714,
    sicDescription: "Example Motor Vehicle Parts",
  },
  DEMO_EXAMPLE_SPECUL_A: {
    netIncome: -200_000_000,
    operatingCashFlow: -150_000_000,
    revenue: 400_000_000,
    dilutedEps: -1,
    totalDebt: 500_000_000,
    cash: 300_000_000,
    sicCode: 2836,
    sicDescription: "Example Biological Products",
  },
};

function annualEntry(value: number, periodEnd: string, form = "10-K") {
  return {
    start: `${Number(periodEnd.slice(0, 4)) - 1}${periodEnd.slice(4)}`,
    end: periodEnd,
    val: value,
    fy: Number(periodEnd.slice(0, 4)),
    fp: "FY",
    form,
    accn: "0000000000-00-000000",
  };
}

/** Build a companyfacts-shaped payload from invented figures. */
export function demoCompanyFacts(company: DemoCompany, periodEnd: string): unknown {
  return {
    cik: "0000000000",
    entityName: "Example Demo Company",
    facts: {
      "us-gaap": {
        NetIncomeLoss: { units: { USD: [annualEntry(company.netIncome, periodEnd)] } },
        NetCashProvidedByUsedInOperatingActivities: {
          units: { USD: [annualEntry(company.operatingCashFlow, periodEnd)] },
        },
        Revenues: { units: { USD: [annualEntry(company.revenue, periodEnd)] } },
        EarningsPerShareDiluted: {
          units: { "USD/shares": [annualEntry(company.dilutedEps, periodEnd)] },
        },
        LongTermDebtNoncurrent: {
          units: { USD: [annualEntry(company.totalDebt, periodEnd)] },
        },
        CashAndCashEquivalentsAtCarryingValue: {
          units: { USD: [annualEntry(company.cash, periodEnd)] },
        },
      },
    },
  };
}

/**
 * Seed synthetic fundamentals for the demo dataset. Never calls SEC.
 * Tickers without an invented company get no row, so they degrade to a data
 * gap rather than a guessed zero.
 */
export function seedDemoFundamentals(
  database: KeelDatabase,
  tickers: string[],
  periodEnd: string,
  now: string,
): number {
  let seeded = 0;
  for (const ticker of tickers) {
    const company = DEMO_COMPANIES[ticker];
    if (!company) continue;
    database.db
      .prepare(
        `INSERT INTO fundamentals(ticker, cik, source, form_type, period_end, is_foreign_filer,
          sic_code, sic_description, payload_json, fetched_at, created_at, pruning_version)
         VALUES (?, '0000000000', 'demo', '10-K', ?, 0, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(ticker) DO UPDATE SET
           source = excluded.source, form_type = excluded.form_type,
           period_end = excluded.period_end, sic_code = excluded.sic_code,
           sic_description = excluded.sic_description,
           payload_json = excluded.payload_json,
           fetched_at = excluded.fetched_at, pruning_version = excluded.pruning_version`,
      )
      .run(
        ticker,
        periodEnd,
        company.sicCode,
        company.sicDescription,
        JSON.stringify(demoCompanyFacts(company, periodEnd)),
        now,
        now,
        CACHE_PRUNING_VERSION,
      );
    seeded += 1;
  }
  return seeded;
}
