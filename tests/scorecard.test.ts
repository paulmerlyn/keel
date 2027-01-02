import { describe, expect, it } from "vitest";
import { loadSeedConfig, type KeelConfig } from "@/config/loader";
import {
  computeScorecard,
  type ScorecardComputationInput,
  type ScorecardTestId,
} from "@/domain/fundamentals/scorecard";
import type { FundamentalsRecord } from "@/domain/fundamentals/sec";
import type { XbrlEntry } from "@/domain/fundamentals/facts";
import { CACHE_PRUNING_VERSION } from "@/domain/fundamentals/prune";

interface SyntheticConcept {
  units: Record<string, XbrlEntry[]>;
}

interface SyntheticPayload {
  facts: Record<string, Record<string, SyntheticConcept>>;
}

interface CompanyOverrides {
  netIncome?: number[];
  revenue?: number[];
  operatingCashFlow?: number[];
  capitalSpending?: number[];
  eps?: number[];
  operatingIncome?: number;
  depreciation?: number;
  interest?: number;
  pretaxIncome?: number;
  taxExpense?: number;
  currentLongDebt?: number;
  shortDebt?: number;
  noncurrentDebt?: number;
  currentCash?: number;
  priorCash?: number;
  currentAssets?: number;
  priorAssets?: number;
  currentEquity?: number;
  priorEquity?: number;
  sicCode?: number;
  foreign?: boolean;
}

const years = [2022, 2023, 2024, 2025, 2026];
const seed = await loadSeedConfig(process.cwd());

function annual(value: number, year: number, conceptIndex: number): XbrlEntry {
  return {
    start: `${year}-01-01`,
    end: `${year}-12-31`,
    val: value,
    form: "10-K",
    fp: "FY",
    accn: `0000000000-00-${String(conceptIndex).padStart(6, "0")}`,
  };
}

function point(value: number, year: number, conceptIndex: number): XbrlEntry {
  return {
    end: `${year}-12-31`,
    val: value,
    form: "10-K",
    fp: "FY",
    accn: `0000000000-00-${String(conceptIndex).padStart(6, "0")}`,
  };
}

function setConcept(
  payload: SyntheticPayload,
  taxonomy: string,
  name: string,
  unit: string,
  entries: XbrlEntry[],
): void {
  payload.facts[taxonomy] ??= {};
  payload.facts[taxonomy]![name] = { units: { [unit]: entries } };
}

function companyRecord(overrides: CompanyOverrides = {}): FundamentalsRecord {
  const payload: SyntheticPayload = { facts: { "us-gaap": {} } };
  const incomes = overrides.netIncome ?? [100, 110, 120, 130, 140];
  const revenue = overrides.revenue ?? [800, 900, 1000, 1000, 1000];
  const cashFlow = overrides.operatingCashFlow ?? [100, 110, 120, 130, 140];
  const capex = overrides.capitalSpending ?? [20, 20, 20, 20, 20];
  const eps = overrides.eps ?? [5, 5, 5, 5, 5];
  const series = (values: number[], offset: number) =>
    values.map((value, index) => annual(value, years[index]!, offset + index));

  setConcept(payload, "us-gaap", "NetIncomeLoss", "USD", series(incomes, 100));
  setConcept(payload, "us-gaap", "Revenues", "USD", series(revenue, 200));
  setConcept(
    payload,
    "us-gaap",
    "NetCashProvidedByUsedInOperatingActivities",
    "USD",
    series(cashFlow, 300),
  );
  setConcept(
    payload,
    "us-gaap",
    "PaymentsToAcquirePropertyPlantAndEquipment",
    "USD",
    series(capex, 400),
  );
  setConcept(
    payload,
    "us-gaap",
    "EarningsPerShareDiluted",
    "USD/shares",
    series(eps, 500),
  );
  setConcept(
    payload,
    "us-gaap",
    "OperatingIncomeLoss",
    "USD",
    [annual(overrides.operatingIncome ?? 80, 2026, 600)],
  );
  setConcept(
    payload,
    "us-gaap",
    "DepreciationDepletionAndAmortization",
    "USD",
    [annual(overrides.depreciation ?? 20, 2026, 601)],
  );
  setConcept(payload, "us-gaap", "InterestExpense", "USD", [
    annual(overrides.interest ?? 25, 2026, 602),
  ]);
  setConcept(
    payload,
    "us-gaap",
    "IncomeLossFromContinuingOperationsBeforeIncomeTaxesExtraordinaryItemsNoncontrollingInterest",
    "USD",
    [annual(overrides.pretaxIncome ?? 100, 2026, 603)],
  );
  setConcept(payload, "us-gaap", "IncomeTaxExpenseBenefit", "USD", [
    annual(overrides.taxExpense ?? 21, 2026, 604),
  ]);

  const currentLongDebt = overrides.currentLongDebt ?? 50;
  const shortDebt = overrides.shortDebt ?? 50;
  const noncurrentDebt = overrides.noncurrentDebt ?? 200;
  setConcept(payload, "us-gaap", "LongTermDebtCurrent", "USD", [
    point(currentLongDebt, 2025, 700),
    point(currentLongDebt, 2026, 701),
  ]);
  setConcept(payload, "us-gaap", "ShortTermBorrowings", "USD", [
    point(shortDebt, 2025, 702),
    point(shortDebt, 2026, 703),
  ]);
  setConcept(payload, "us-gaap", "LongTermDebtNoncurrent", "USD", [
    point(noncurrentDebt, 2025, 704),
    point(noncurrentDebt, 2026, 705),
  ]);
  setConcept(payload, "us-gaap", "Assets", "USD", [
    point(overrides.priorAssets ?? 10_000, 2025, 710),
    point(overrides.currentAssets ?? 10_000, 2026, 711),
  ]);
  setConcept(payload, "us-gaap", "CashAndCashEquivalentsAtCarryingValue", "USD", [
    point(overrides.priorCash ?? 150, 2025, 706),
    point(overrides.currentCash ?? 200, 2026, 707),
  ]);
  setConcept(payload, "us-gaap", "StockholdersEquity", "USD", [
    point(overrides.priorEquity ?? 450, 2025, 708),
    point(overrides.currentEquity ?? 500, 2026, 709),
  ]);

  return {
    ticker: "SYNTH",
    cik: "0000000000",
    source: "sec",
    formType: "10-K",
    periodEnd: "2026-12-31",
    isForeignFiler: overrides.foreign ?? false,
    sicCode: overrides.sicCode ?? 7372,
    sicDescription: "Example Software Services",
    payload,
    fetchedAt: "2027-01-19T00:00:00.000Z",
    pruningVersion: CACHE_PRUNING_VERSION,
  };
}

function scorecardInput(
  fundamentals: FundamentalsRecord | null = companyRecord(),
  policy: KeelConfig = seed,
  overrides: Partial<ScorecardComputationInput> = {},
): ScorecardComputationInput {
  return {
    ticker: "SYNTH",
    instrumentType: "us_operating_company",
    sicCode: fundamentals?.sicCode ?? null,
    fundamentals,
    priceUsdCents: 1_000,
    priceDate: "2027-01-19",
    provenance: {
      source: "real",
      datasetId: "synthetic-portfolio",
      datasetVersion: "1",
    },
    profileVersion: 1,
    policyVersion: 1,
    policy,
    now: "2027-01-20T00:00:00.000Z",
    ...overrides,
  };
}

function testById(
  result: ReturnType<typeof computeScorecard>,
  id: ScorecardTestId,
) {
  return result.tests.find((test) => test.id === id)!;
}

function changedPolicy(update: (policy: KeelConfig) => void): KeelConfig {
  const policy = structuredClone(seed);
  update(policy);
  return policy;
}

describe("deterministic earnings-durability scorecards", () => {
  it("matches hand-computed sturdy-company scores and records every input", () => {
    const result = computeScorecard(scorecardInput());

    // Net debt/EBITDA is 1.0, scoring 83.33; interest coverage is 4.0, scoring
    // 50, so debt is 83.33*60% + 50*40% = 70. FCF is 330/3,000 = 11% and
    // conversion is 330/390 = 0.8462, for a cash score of 87.18. NOPAT is
    // 80*(1-21%) = 63.2 on 600 average invested capital: ROIC 10.53%, score
    // 52.67. Stability and valuation score 100, making the overall score 81.97.
    expect(testById(result, "debt").score).toBe(70);
    expect(testById(result, "cash").score).toBe(87.18);
    expect(testById(result, "roic").score).toBe(52.67);
    expect(testById(result, "stability").score).toBe(100);
    expect(testById(result, "valuation").score).toBe(100);
    expect(result.score).toBe(81.97);
    expect(result.tests.filter((test) => test.status === "scored")).toHaveLength(5);
    expect(result.trafficLight).toBe("green");
    expect(result.confidence).toBe(1);
    expect(result.dataGaps.map((gap) => gap.code)).toContain("price_history_unavailable");
    expect(testById(result, "debt").inputs).toContainEqual(
      expect.objectContaining({ name: "netDebtToEbitda", value: 1, unit: "ratio" }),
    );
    expect(testById(result, "stability").inputs).toContainEqual(
      expect.objectContaining({ name: "annualObservationCount", value: 5 }),
    );
    expect(result.overallThresholds).toContainEqual(
      expect.objectContaining({ name: "minScoredTests", value: 3 }),
    );
  });

  it("grades a fragile synthetic company red from debt, cash conversion, and loss years", () => {
    const record = companyRecord({
      netIncome: [100, -100, 500, -100, 200],
      revenue: [100, 100, 100, 100, 100],
      operatingCashFlow: [10, 10, 10, 10, 10],
      capitalSpending: [10, 10, 10, 10, 10],
      eps: [1, 1, 1, 1, 1],
      operatingIncome: -50,
      depreciation: 10,
      interest: 10,
      pretaxIncome: 100,
      taxExpense: 20,
      currentLongDebt: 50,
      shortDebt: 50,
      noncurrentDebt: 600,
      currentCash: 100,
      priorCash: 100,
      currentEquity: 300,
      priorEquity: 300,
    });
    const result = computeScorecard(
      scorecardInput(record, seed, { priceUsdCents: 10_000 }),
    );

    // EBITDA is -40 with 600 net debt, so leverage and coverage score zero.
    // Three-year FCF and FCF margin/conversion are zero. Variability is above
    // twice its ceiling and the loss-year penalty cannot raise it; P/E is 100.
    expect(testById(result, "debt").score).toBe(0);
    expect(testById(result, "cash").score).toBe(0);
    expect(testById(result, "stability").score).toBe(0);
    expect(testById(result, "valuation").score).toBe(0);
    expect(result.score).toBe(0);
    expect(result.trafficLight).toBe("red");
  });

  it("interpolates smoothly immediately around the configured ROIC gate", () => {
    const below = computeScorecard(
      scorecardInput(companyRecord({ operatingIncome: 59.4, depreciation: 20, taxExpense: 0 })),
    );
    const above = computeScorecard(
      scorecardInput(companyRecord({ operatingIncome: 60.6, depreciation: 20, taxExpense: 0 })),
    );

    expect(testById(below, "roic").score).toBe(49.5);
    expect(testById(above, "roic").score).toBe(50.5);
  });

  it("handles negative EBITDA, zero interest, negative EPS, and all-loss history explicitly", () => {
    const negativeEbitda = computeScorecard(
      scorecardInput(companyRecord({ operatingIncome: -50, depreciation: 10 })),
    );
    expect(testById(negativeEbitda, "debt").subscores[0]?.score).toBe(0);
    expect(testById(negativeEbitda, "debt").reason).toMatch(/EBITDA is zero or negative/i);

    const noInterest = computeScorecard(scorecardInput(companyRecord({ interest: 0 })));
    expect(testById(noInterest, "debt").subscores[1]?.score).toBe(100);
    expect(testById(noInterest, "debt").inputs).toContainEqual(
      expect.objectContaining({ name: "interestCoverage", value: "unbounded" }),
    );

    const noProfitToValue = computeScorecard(scorecardInput(companyRecord({ eps: [-1, -1, -1, -1, -1] })));
    expect(testById(noProfitToValue, "valuation").status).toBe("not_applicable");
    expect(testById(noProfitToValue, "valuation").reason).toMatch(/no trailing profit/i);

    const allLosses = computeScorecard(
      scorecardInput(companyRecord({ netIncome: [-100, -90, -80, -70, -60] })),
    );
    expect(testById(allLosses, "stability").score).toBe(0);
    expect(testById(allLosses, "stability").reason).toMatch(/every annual observation is a loss/i);
  });

  it("uses each retained interest-expense fallback before reporting a gap", () => {
    for (const [index, concept] of [
      "InterestExpenseDebt",
      "InterestAndDebtExpense",
      "InterestExpenseNonoperating",
      "InterestExpenseNonOperating",
    ].entries()) {
      const record = companyRecord();
      const payload = record.payload as SyntheticPayload;
      delete payload.facts["us-gaap"]!["InterestExpense"];
      setConcept(payload, "us-gaap", concept, "USD", [
        annual(25, 2026, 810 + index),
      ]);

      const debt = testById(computeScorecard(scorecardInput(record)), "debt");
      expect(debt.status).toBe("scored");
      expect(debt.inputs).toContainEqual(
        expect.objectContaining({ name: "interestExpense", value: 2_500 }),
      );
    }
  });

  it("scores debt on leverage alone when no interest-expense fact is reported", () => {
    const record = companyRecord();
    const payload = record.payload as SyntheticPayload;
    delete payload.facts["us-gaap"]!["InterestExpense"];
    const result = computeScorecard(scorecardInput(record));
    const debt = testById(result, "debt");

    expect(debt.status).toBe("scored");
    expect(debt.score).toBe(83.33);
    expect(debt.subscores).toEqual([
      { name: "leverage", score: 83.33, weightPct: 100 },
    ]);
    expect(debt.reason).toMatch(/interest expense was not reported.*net debt to EBITDA alone/i);
    expect(result.dataGaps).toContainEqual(
      expect.objectContaining({ code: "interest_expense_unavailable", testId: "debt" }),
    );
  });

  it("does not substitute stale interest expense for current coverage", () => {
    const record = companyRecord();
    const payload = record.payload as SyntheticPayload;
    setConcept(payload, "us-gaap", "InterestExpense", "USD", [
      annual(25, 2018, 820),
    ]);
    const result = computeScorecard(scorecardInput(record));

    expect(testById(result, "debt").status).toBe("data_gap");
    expect(result.dataGaps).toContainEqual(
      expect.objectContaining({ code: "stale_ttm_input", testId: "debt" }),
    );
  });

  it("uses the same reported debt and balance-sheet date for debt load and ROIC", () => {
    const record = companyRecord();
    const result = computeScorecard(scorecardInput(record));
    const debt = testById(result, "debt");
    const roic = testById(result, "roic");

    expect(debt.inputs.find((input) => input.name === "totalDebt")?.value).toBe(30_000);
    expect(roic.inputs.find((input) => input.name === "currentDebt")?.value).toBe(30_000);
    expect(roic.inputs.find((input) => input.name === "currentInvestedCapital")?.value).toBe(60_000);
    expect(debt.reason).toMatch(/reported current and noncurrent amounts/i);
    expect(roic.reason).toMatch(/reported current and noncurrent amounts/i);
    expect(result.confidence).toBe(1);
  });

  it("uses a reported LongTermDebt total and does not infer a missing current portion as zero", () => {
    const directTotal = companyRecord();
    const directPayload = directTotal.payload as SyntheticPayload;
    setConcept(directPayload, "us-gaap", "LongTermDebt", "USD", [
      point(350, 2026, 901),
      point(330, 2025, 902),
    ]);
    const direct = computeScorecard(scorecardInput(directTotal));
    expect(testById(direct, "debt").inputs).toContainEqual(
      expect.objectContaining({ name: "totalDebt", value: 35_000 }),
    );
    expect(testById(direct, "roic").inputs).toContainEqual(
      expect.objectContaining({ name: "currentDebt", value: 35_000 }),
    );

    const incomplete = companyRecord();
    const incompleteFacts = (incomplete.payload as SyntheticPayload).facts["us-gaap"]!;
    delete incompleteFacts["LongTermDebtCurrent"];
    delete incompleteFacts["ShortTermBorrowings"];
    delete incompleteFacts["DebtCurrent"];
    delete incompleteFacts["LongTermDebtAndFinanceLeaseObligationsCurrent"];
    const withoutCurrentPortion = computeScorecard(scorecardInput(incomplete));
    expect(testById(withoutCurrentPortion, "debt").status).toBe("data_gap");
    expect(testById(withoutCurrentPortion, "roic").status).toBe("data_gap");
    expect(testById(withoutCurrentPortion, "debt").inputs).toContainEqual(
      expect.objectContaining({ name: "noncurrentDebt", value: 20_000 }),
    );
    expect(testById(withoutCurrentPortion, "debt").inputs).toContainEqual(
      expect.objectContaining({ name: "currentDebt", value: null }),
    );
  });

  it("uses the latest complete shared balance date instead of a newer partial filing", () => {
    const record = companyRecord();
    setConcept(
      record.payload as SyntheticPayload,
      "us-gaap",
      "CashAndCashEquivalentsAtCarryingValue",
      "USD",
      [
        point(200, 2025, 910),
        point(200, 2026, 911),
        {
          end: "2027-01-15",
          val: 250,
          form: "10-Q",
          fp: "Q1",
          accn: "0000000000-00-000912",
        },
      ],
    );
    const result = computeScorecard(scorecardInput(record));
    const debt = testById(result, "debt");
    const roic = testById(result, "roic");

    expect(debt.status).toBe("scored");
    expect(roic.status).toBe("scored");
    expect(debt.inputs.find((input) => input.name === "totalDebt")?.period).toBe("2026-12-31");
    expect(roic.inputs.find((input) => input.name === "currentDebt")?.period).toBe("2026-12-31");
  });

  it("uses aggregate or paired depreciation and amortization facts without filling missing pieces with zero", () => {
    const aggregateRecord = companyRecord();
    const aggregateFacts = (aggregateRecord.payload as SyntheticPayload).facts["us-gaap"]!;
    delete aggregateFacts["DepreciationDepletionAndAmortization"];
    setConcept(aggregateRecord.payload as SyntheticPayload, "us-gaap", "DepreciationAndAmortization", "USD", [
      annual(30, 2026, 920),
    ]);
    const aggregateResult = computeScorecard(scorecardInput(aggregateRecord));
    expect(testById(aggregateResult, "debt").status).toBe("scored");
    expect(testById(aggregateResult, "debt").inputs).toContainEqual(
      expect.objectContaining({ name: "ebitda", value: 11_000 }),
    );

    const componentRecord = companyRecord();
    const componentFacts = (componentRecord.payload as SyntheticPayload).facts["us-gaap"]!;
    delete componentFacts["DepreciationDepletionAndAmortization"];
    setConcept(componentRecord.payload as SyntheticPayload, "us-gaap", "Depreciation", "USD", [
      annual(15, 2026, 921),
    ]);
    setConcept(componentRecord.payload as SyntheticPayload, "us-gaap", "AmortizationOfIntangibleAssets", "USD", [
      annual(5, 2026, 922),
    ]);
    const componentResult = computeScorecard(scorecardInput(componentRecord));
    expect(testById(componentResult, "debt").status).toBe("scored");
    expect(testById(componentResult, "debt").inputs).toContainEqual(
      expect.objectContaining({ name: "ebitda", value: 10_000 }),
    );

    delete componentFacts["AmortizationOfIntangibleAssets"];
    const missingComponent = computeScorecard(scorecardInput(componentRecord));
    expect(testById(missingComponent, "debt").status).toBe("data_gap");
  });

  it("marks negative or near-zero invested capital not applicable", () => {
    const result = computeScorecard(
      scorecardInput(companyRecord({ currentEquity: -500, priorEquity: -500 })),
    );

    expect(testById(result, "roic").status).toBe("not_applicable");
    expect(testById(result, "roic").reason).toMatch(/at or below/i);
  });

  it("uses the configured assets-relative ROIC cutoff and falls back to zero without assets", () => {
    const below = computeScorecard(
      scorecardInput(
        companyRecord({
          currentAssets: 100_000,
          priorAssets: 100_000,
          currentEquity: 899,
          priorEquity: 899,
          currentCash: 200,
          priorCash: 200,
        }),
      ),
    );
    const above = computeScorecard(
      scorecardInput(
        companyRecord({
          currentAssets: 100_000,
          priorAssets: 100_000,
          currentEquity: 901,
          priorEquity: 901,
          currentCash: 200,
          priorCash: 200,
        }),
      ),
    );

    expect(testById(below, "roic").status).toBe("not_applicable");
    expect(testById(below, "roic").thresholds).toContainEqual(
      expect.objectContaining({ name: "minInvestedCapitalPctOfAssets", value: 1 }),
    );
    expect(testById(above, "roic").status).toBe("scored");

    const positiveCapitalWithoutAssets = companyRecord();
    delete (positiveCapitalWithoutAssets.payload as SyntheticPayload).facts["us-gaap"]!["Assets"];
    expect(
      testById(
        computeScorecard(scorecardInput(positiveCapitalWithoutAssets)),
        "roic",
      ).status,
    ).toBe("scored");

    const withoutAssets = companyRecord({
      currentEquity: -500,
      priorEquity: -500,
    });
    delete (withoutAssets.payload as SyntheticPayload).facts["us-gaap"]!["Assets"];
    const fallback = computeScorecard(scorecardInput(withoutAssets));
    expect(testById(fallback, "roic").status).toBe("not_applicable");
    expect(testById(fallback, "roic").reason).toMatch(/total assets are unavailable/i);

    const zeroCutoff = computeScorecard(
      scorecardInput(
        companyRecord({
          currentAssets: 100_000,
          priorAssets: 100_000,
          currentEquity: 899,
          priorEquity: 899,
          currentCash: 200,
          priorCash: 200,
        }),
        changedPolicy((policy) => {
          policy.scorecard.minInvestedCapitalPctOfAssets = 0;
        }),
      ),
    );
    expect(testById(zeroCutoff, "roic").status).toBe("scored");
  });

  it("changes scorecard behavior when configured windows, weights, and gates change", () => {
    const record = companyRecord();
    const shorterHistory = computeScorecard(
      scorecardInput(
        record,
        changedPolicy((policy) => {
          policy.scorecard.historyYears = 3;
        }),
      ),
    );
    expect(testById(shorterHistory, "stability").inputs).toContainEqual(
      expect.objectContaining({ name: "annualObservationCount", value: 3 }),
    );

    const lowerObservationMinimum = computeScorecard(
      scorecardInput(
        companyRecord({ netIncome: [100, 110] }),
        changedPolicy((policy) => {
          policy.scorecard.minAnnualObservations = 2;
        }),
      ),
    );
    expect(testById(lowerObservationMinimum, "stability").status).toBe("scored");

    const shorterCashWindow = computeScorecard(
      scorecardInput(
        record,
        changedPolicy((policy) => {
          policy.scorecard.cashWindowYears = 2;
        }),
      ),
    );
    expect(testById(shorterCashWindow, "cash").inputs).toContainEqual(
      expect.objectContaining({ name: "operatingCashFlowTotal", value: 27_000 }),
    );

    const lossRecord = companyRecord({ netIncome: [100, -10, 100, 100, 100] });
    const noLossPenalty = computeScorecard(
      scorecardInput(
        lossRecord,
        changedPolicy((policy) => {
          policy.scorecard.lossYearPenaltyPoints = 0;
        }),
      ),
    );
    const defaultLossPenalty = computeScorecard(scorecardInput(lossRecord));
    expect(testById(noLossPenalty, "stability").score).toBe(
      testById(defaultLossPenalty, "stability").score! + 15,
    );

    const higherExcellentPe = computeScorecard(
      scorecardInput(
        record,
        changedPolicy((policy) => {
          policy.scorecard.valuationExcellentPe = 20;
        }),
        { priceUsdCents: 7_500 },
      ),
    );
    const defaultExcellentPe = computeScorecard(
      scorecardInput(record, seed, { priceUsdCents: 7_500 }),
    );
    expect(testById(higherExcellentPe, "valuation").score).toBe(100);
    expect(testById(higherExcellentPe, "valuation").score).toBeGreaterThan(
      testById(defaultExcellentPe, "valuation").score!,
    );

    const fourScored = computeScorecard(
      scorecardInput(companyRecord({ eps: [-1, -1, -1, -1, -1] })),
    );
    const fiveRequired = computeScorecard(
      scorecardInput(
        companyRecord({ eps: [-1, -1, -1, -1, -1] }),
        changedPolicy((policy) => {
          policy.scorecard.minScoredTests = 5;
        }),
      ),
    );
    expect(fourScored.score).not.toBeNull();
    expect(fiveRequired.score).toBeNull();

    const leverageOnly = computeScorecard(
      scorecardInput(
        record,
        changedPolicy((policy) => {
          policy.scorecard.debtSubWeight = { leverage: 100, coverage: 0 };
        }),
      ),
    );
    const coverageOnly = computeScorecard(
      scorecardInput(
        record,
        changedPolicy((policy) => {
          policy.scorecard.debtSubWeight = { leverage: 0, coverage: 100 };
        }),
      ),
    );
    expect(testById(leverageOnly, "debt").score).toBe(83.33);
    expect(testById(coverageOnly, "debt").score).toBe(50);

    const marginOnly = computeScorecard(
      scorecardInput(
        record,
        changedPolicy((policy) => {
          policy.scorecard.cashSubWeight = { margin: 100, conversion: 0 };
        }),
      ),
    );
    const conversionOnly = computeScorecard(
      scorecardInput(
        record,
        changedPolicy((policy) => {
          policy.scorecard.cashSubWeight = { margin: 0, conversion: 100 };
        }),
      ),
    );
    expect(testById(marginOnly, "cash").score).toBe(100);
    expect(testById(conversionOnly, "cash").score).toBe(74.36);

    const higherMinimumTax = computeScorecard(
      scorecardInput(
        companyRecord({ taxExpense: 0 }),
        changedPolicy((policy) => {
          policy.scorecard.effectiveTaxRateMinPct = 10;
        }),
      ),
    );
    expect(testById(higherMinimumTax, "roic").inputs).toContainEqual(
      expect.objectContaining({ name: "effectiveTaxRate", value: 10 }),
    );

    const lowerMaximumTax = computeScorecard(
      scorecardInput(
        companyRecord({ taxExpense: 50 }),
        changedPolicy((policy) => {
          policy.scorecard.effectiveTaxRateMaxPct = 20;
        }),
      ),
    );
    expect(testById(lowerMaximumTax, "roic").inputs).toContainEqual(
      expect.objectContaining({ name: "effectiveTaxRate", value: 20 }),
    );

    const financialsRangeChanged = computeScorecard(
      scorecardInput(
        companyRecord({ sicCode: 6021 }),
        changedPolicy((policy) => {
          policy.scorecard.financialSicRanges = [{ start: 7000, end: 7999 }];
        }),
      ),
    );
    expect(testById(financialsRangeChanged, "debt").status).toBe("scored");
  });

  it("applies each configured confidence weight to the corresponding evidence", () => {
    const record = companyRecord({ foreign: true });
    const overrides = { priceUsdCents: null, priceDate: null };
    const changedWeights: Array<(policy: KeelConfig) => void> = [
      (policy) => {
        policy.scorecard.confidenceWeight.testCoverage = 30;
        policy.scorecard.confidenceWeight.historyCoverage = 30;
      },
      (policy) => {
        policy.scorecard.confidenceWeight.historyCoverage = 10;
        policy.scorecard.confidenceWeight.testCoverage = 50;
      },
      (policy) => {
        policy.scorecard.confidenceWeight.foreignEvidence = 5;
        policy.scorecard.confidenceWeight.testCoverage = 50;
      },
      (policy) => {
        policy.scorecard.confidenceWeight.priceFreshness = 20;
        policy.scorecard.confidenceWeight.testCoverage = 30;
      },
      (policy) => {
        policy.scorecard.confidenceWeight.fundamentalsFreshness = 5;
        policy.scorecard.confidenceWeight.testCoverage = 50;
      },
    ];
    const baseline = computeScorecard(scorecardInput(record, seed, overrides)).confidence;

    for (const update of changedWeights) {
      const result = computeScorecard(
        scorecardInput(record, changedPolicy(update), overrides),
      );
      expect(result.confidence).not.toBe(baseline);
    }
  });

  it("returns explicit gaps rather than guessed debt or cash-flow values", () => {
    const record = companyRecord();
    const payload = record.payload as SyntheticPayload;
    delete payload.facts["us-gaap"]!["LongTermDebtCurrent"];
    delete payload.facts["us-gaap"]!["ShortTermBorrowings"];
    delete payload.facts["us-gaap"]!["LongTermDebtNoncurrent"];
    delete payload.facts["us-gaap"]!["PaymentsToAcquirePropertyPlantAndEquipment"];
    const result = computeScorecard(scorecardInput(record));

    expect(testById(result, "debt").status).toBe("data_gap");
    expect(testById(result, "cash").status).toBe("data_gap");
    expect(testById(result, "cash").inputs).not.toContainEqual(
      expect.objectContaining({ name: "capitalSpending" }),
    );
    expect(result.dataGaps.some((gap) => gap.concepts.some((concept) => concept.includes("PaymentsToAcquire")))).toBe(true);
  });

  it("uses reported total debt or same-period noncurrent and current-debt fallbacks", () => {
    const reportedTotal = companyRecord();
    const reportedPayload = reportedTotal.payload as SyntheticPayload;
    delete reportedPayload.facts["us-gaap"]!["LongTermDebtCurrent"];
    delete reportedPayload.facts["us-gaap"]!["ShortTermBorrowings"];
    delete reportedPayload.facts["us-gaap"]!["LongTermDebtNoncurrent"];
    setConcept(reportedPayload, "us-gaap", "LongTermDebt", "USD", [
      point(300, 2026, 720),
    ]);
    const reportedResult = computeScorecard(scorecardInput(reportedTotal));
    expect(testById(reportedResult, "debt").status).toBe("scored");
    expect(testById(reportedResult, "debt").inputs).toContainEqual(
      expect.objectContaining({ name: "totalDebt", value: 30_000, period: "2026-12-31" }),
    );

    const currentAggregate = companyRecord();
    const currentPayload = currentAggregate.payload as SyntheticPayload;
    delete currentPayload.facts["us-gaap"]!["LongTermDebtCurrent"];
    delete currentPayload.facts["us-gaap"]!["ShortTermBorrowings"];
    setConcept(currentPayload, "us-gaap", "DebtCurrent", "USD", [
      point(100, 2025, 721),
      point(100, 2026, 722),
    ]);
    const aggregateResult = computeScorecard(scorecardInput(currentAggregate));
    expect(testById(aggregateResult, "debt").status).toBe("scored");
    expect(testById(aggregateResult, "debt").inputs).toContainEqual(
      expect.objectContaining({ name: "totalDebt", value: 30_000, period: "2026-12-31" }),
    );

    const longTermCurrent = companyRecord();
    const longTermPayload = longTermCurrent.payload as SyntheticPayload;
    delete longTermPayload.facts["us-gaap"]!["ShortTermBorrowings"];
    const longTermResult = computeScorecard(scorecardInput(longTermCurrent));
    expect(testById(longTermResult, "debt").status).toBe("scored");
    expect(testById(longTermResult, "debt").inputs).toContainEqual(
      expect.objectContaining({ name: "totalDebt", value: 25_000, period: "2026-12-31" }),
    );
  });

  it("does not infer a missing current-debt portion as zero without a reported total", () => {
    const noncurrentOnly = companyRecord();
    const payload = noncurrentOnly.payload as SyntheticPayload;
    delete payload.facts["us-gaap"]!["LongTermDebtCurrent"];
    delete payload.facts["us-gaap"]!["ShortTermBorrowings"];
    const result = computeScorecard(scorecardInput(noncurrentOnly));
    expect(testById(result, "debt").status).toBe("data_gap");
    expect(testById(result, "debt").inputs).toContainEqual(
      expect.objectContaining({ name: "totalDebt", value: null, period: "2026-12-31" }),
    );
    expect(testById(result, "roic").status).toBe("data_gap");
    expect(testById(result, "debt").reason).toMatch(/will not assume it is zero/i);
    expect(testById(result, "roic").reason).toMatch(/will not assume it is zero/i);
    expect(result.tests.filter((test) => test.status === "scored")).toHaveLength(3);

    const olderNoncurrentOnly = companyRecord();
    const olderPayload = olderNoncurrentOnly.payload as SyntheticPayload;
    delete olderPayload.facts["us-gaap"]!["LongTermDebtCurrent"];
    delete olderPayload.facts["us-gaap"]!["ShortTermBorrowings"];
    olderPayload.facts["us-gaap"]!["LongTermDebtNoncurrent"]!.units.USD = [
      point(200, 2025, 723),
    ];
    const olderResult = computeScorecard(scorecardInput(olderNoncurrentOnly));
    expect(testById(olderResult, "debt").status).toBe("data_gap");
    expect(testById(olderResult, "roic").status).toBe("data_gap");
  });

  it("matches annual cash periods by end date even when fiscal-year labels differ", () => {
    const record = companyRecord();
    const concepts = [
      "NetIncomeLoss",
      "Revenues",
      "NetCashProvidedByUsedInOperatingActivities",
      "PaymentsToAcquirePropertyPlantAndEquipment",
    ];
    const payload = record.payload as SyntheticPayload;
    concepts.forEach((name, conceptIndex) => {
      for (const entry of payload.facts["us-gaap"]![name]!.units.USD) {
        entry.fy = Number(entry.end!.slice(0, 4)) + conceptIndex + 10;
      }
    });

    const result = computeScorecard(scorecardInput(record));
    expect(testById(result, "cash").status).toBe("scored");
    expect(testById(result, "cash").inputs).toContainEqual(
      expect.objectContaining({ name: "freeCashFlowTotal", period: "2026-12-31,2025-12-31,2024-12-31" }),
    );
  });

  it("matches annual cash periods across non-December fiscal ends by end date and duration", () => {
    const record = companyRecord();
    const concepts = [
      "NetIncomeLoss",
      "Revenues",
      "NetCashProvidedByUsedInOperatingActivities",
      "PaymentsToAcquirePropertyPlantAndEquipment",
    ];
    const endOffsets = [0, 2, -1, 1];
    const payload = record.payload as SyntheticPayload;
    concepts.forEach((name, conceptIndex) => {
      for (const entry of payload.facts["us-gaap"]![name]!.units.USD) {
        const fiscalYear = entry.end!.slice(0, 4);
        const end = Date.parse(`${fiscalYear}-11-30`) + endOffsets[conceptIndex]! * 86_400_000;
        entry.end = new Date(end).toISOString().slice(0, 10);
        entry.start = new Date(end - 364 * 86_400_000).toISOString().slice(0, 10);
      }
    });

    const result = computeScorecard(scorecardInput(record));
    expect(testById(result, "cash").status).toBe("scored");
    expect(testById(result, "cash").inputs).toContainEqual(
      expect.objectContaining({ name: "freeCashFlowTotal", period: "2026-11-30,2025-11-30,2024-11-30" }),
    );
  });

  it("rejects stale TTM operating, interest, tax, and EPS facts instead of scoring them", () => {
    const record = companyRecord();
    const payload = record.payload as SyntheticPayload;
    const staleInputs = [
      ["OperatingIncomeLoss", 800],
      ["DepreciationDepletionAndAmortization", 801],
      ["InterestExpense", 802],
      ["IncomeLossFromContinuingOperationsBeforeIncomeTaxesExtraordinaryItemsNoncontrollingInterest", 803],
      ["IncomeTaxExpenseBenefit", 804],
      ["EarningsPerShareDiluted", 805],
    ] as const;
    for (const [name, conceptIndex] of staleInputs) {
      const unit = name === "EarningsPerShareDiluted" ? "USD/shares" : "USD";
      setConcept(payload, "us-gaap", name, unit, [
        annual(1_000_000_000_000, 2018, conceptIndex),
      ]);
    }

    const result = computeScorecard(scorecardInput(record));
    for (const id of ["debt", "roic", "valuation"] as const) {
      expect(testById(result, id).status).toBe("data_gap");
      expect(result.dataGaps).toContainEqual(
        expect.objectContaining({ code: "stale_ttm_input", testId: id }),
      );
    }
    expect(testById(result, "debt").inputs).toContainEqual(
      expect.objectContaining({ name: "ebitda", value: null }),
    );
  });

  it("leaves the overall score null below the minimum scored-test count", () => {
    const result = computeScorecard(scorecardInput(null));

    expect(result.score).toBeNull();
    expect(result.status).toBe("data_gap");
    expect(result.dataGaps.map((gap) => gap.code)).toContain("minimum_scored_tests_not_met");
  });

  it("renormalizes overall test weights when valuation is not applicable", () => {
    const result = computeScorecard(
      scorecardInput(companyRecord({ eps: [-1, -1, -1, -1, -1] })),
    );
    const otherScores = result.tests
      .filter((test) => test.id !== "valuation")
      .map((test) => test.score!);
    const handComputed = Math.round((otherScores.reduce((sum, score) => sum + score, 0) / 4) * 100) / 100;

    expect(testById(result, "valuation").status).toBe("not_applicable");
    expect(result.score).toBe(handComputed);
    expect(result.score).toBe(77.46);
  });

  it("marks financial-company debt, cash, and ROIC tests not applicable", () => {
    const record = companyRecord({ sicCode: 6021 });
    const result = computeScorecard(scorecardInput(record));

    expect(testById(result, "debt").status).toBe("not_applicable");
    expect(testById(result, "cash").status).toBe("not_applicable");
    expect(testById(result, "roic").status).toBe("not_applicable");
    expect(result.score).toBeNull();
  });

  it("lowers confidence for partial foreign-filer evidence without filling a missing concept", () => {
    const domestic = companyRecord();
    const domesticPayload = domestic.payload as SyntheticPayload;
    delete domesticPayload.facts["us-gaap"]!["PaymentsToAcquirePropertyPlantAndEquipment"];
    const foreign = { ...domestic, isForeignFiler: true };
    const domesticResult = computeScorecard(scorecardInput(domestic));
    const foreignResult = computeScorecard(scorecardInput(foreign));

    expect(testById(foreignResult, "cash").status).toBe("data_gap");
    expect(foreignResult.confidence).toBeCloseTo(domesticResult.confidence - 0.075, 6);
    expect(foreignResult.dataGaps.map((gap) => gap.code)).toContain("foreign_filer_partial_evidence");
    expect(testById(foreignResult, "cash").inputs).not.toContainEqual(
      expect.objectContaining({ name: "capitalSpending" }),
    );
  });

  it("returns byte-identical results for the same inputs and profile", () => {
    const input = scorecardInput();
    expect(JSON.stringify(computeScorecard(input))).toBe(
      JSON.stringify(computeScorecard(input)),
    );
  });

  it("returns an overall not-applicable result for funds without company earnings", () => {
    const result = computeScorecard(
      scorecardInput(null, seed, { instrumentType: "etf" }),
    );

    expect(result.status).toBe("not_applicable");
    expect(result.score).toBeNull();
    expect(result.tests.every((test) => test.status === "not_applicable")).toBe(true);
  });
});
