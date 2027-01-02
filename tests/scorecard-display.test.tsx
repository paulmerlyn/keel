import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { HoldingRow } from "@/domain/conformity/holdings";
import type { ScorecardResult, ScorecardTestId } from "@/domain/fundamentals/scorecard";
import type {
  ScorecardWithExplanation,
  StoredScorecardExplanation,
} from "@/domain/fundamentals/scorecard-store";
import { ReviewClient, type ReviewProgress } from "@/app/review/review-client";
import {
  durabilityCategory,
  filterHoldings,
  sortHoldings,
} from "@/app/scorecard-display";
import {
  explanationActionLabel,
  explanationState,
  prepareExplanationQueue,
  prioritizeManualExplanation,
  queueActivities,
  runExplanationQueue,
  type ExplanationQueueItem,
} from "@/app/scorecard-explanation-queue";

const testIds: ScorecardTestId[] = ["debt", "cash", "roic", "stability", "valuation"];

function makeScorecard(
  ticker: string,
  score: number | null,
  trafficLight: ScorecardResult["trafficLight"],
  status: ScorecardResult["status"] = score === null ? "data_gap" : "scored",
): ScorecardWithExplanation {
  const tests = testIds.map((id, index) => ({
    id,
    label: id,
    score: index === 0 ? score : null,
    status: index === 0 && score !== null ? "scored" as const : "data_gap" as const,
    trafficLight: index === 0 ? trafficLight : null,
    reason: index === 0 ? "Cash flow is steady." : "Required filing facts are missing.",
    inputs:
      index === 0
        ? [{ name: "netDebtToEbitda", value: 1.2, unit: "ratio", period: "2026-12-31", source: null }]
        : [],
    thresholds: [],
    subscores: [],
  }));
  return {
    scorecardId: `scr_demo_${ticker}`,
    ticker,
    status,
    computedAt: "2027-01-20T00:00:00.000Z",
    profileVersion: 1,
    policyVersion: 1,
    computationVersion: "1",
    score,
    trafficLight,
    confidence: 0.6,
    confidenceInputs: {
      testCoverage: 0.2,
      scoredTestCount: score === null ? 0 : 1,
      totalTestCount: 5,
      historyCoverage: 0.6,
      annualObservationCount: 3,
      historyYearsRequested: 5,
      foreignFiler: false,
      foreignEvidence: 1,
      priceFreshness: 0,
      priceFreshnessBudgetDays: 1,
      fundamentalsFreshness: 0,
      fundamentalsFreshnessBudgetDays: 7,
      weights: {
        testCoverage: 20,
        historyCoverage: 20,
        foreignEvidence: 20,
        priceFreshness: 20,
        fundamentalsFreshness: 20,
      },
    },
    overallThresholds: [],
    provenance: {
      source: "demo",
      datasetId: "demo-portfolio",
      datasetVersion: "1",
      fundamentalsFetchedAt: "2026-01-01T00:00:00.000Z",
      priceDate: "2026-01-02",
      periodsUsed: ["2026"],
    },
    tests,
    dataGaps: [
      {
        code: "price_history_unavailable",
        testId: "valuation",
        reason: "Historical share prices are not stored.",
        concepts: [],
      },
    ],
    explanation: null,
  };
}

function holding(ticker: string, bucket = "fits_preference", valueUsdCents = 100_000): HoldingRow {
  return {
    ticker,
    investmentName: `Example Company ${ticker}`,
    instrumentType: "us_operating_company",
    valueUsdCents,
    weightPct: 10,
    bucket,
    method: "deterministic_rule",
    fundamentalsStatus: "Synthetic demo fundamentals",
    needsDecision: false,
  };
}

const initialProgress: ReviewProgress = {
  total: 1,
  manualLabels: 0,
  deterministic: 1,
  registryHints: 0,
  ai: 0,
  unclassified: 0,
  classifiedWeightPct: 100,
};

describe("scorecard display", () => {
  it("uses the score's traffic-light word and keeps unscored holdings last", () => {
    const sturdy = makeScorecard("STURDY", 80, "green");
    const mixed = makeScorecard("MIXED", 55, "amber");
    const fragile = makeScorecard("FRAGILE", 30, "red");
    const missing = makeScorecard("MISSING", null, null);
    expect(durabilityCategory(sturdy)).toBe("sturdy");
    expect(durabilityCategory(mixed)).toBe("mixed");
    expect(durabilityCategory(fragile)).toBe("fragile");
    expect(durabilityCategory(missing)).toBe("not_scored");

    const records = { STURDY: sturdy, MIXED: mixed, FRAGILE: fragile, MISSING: missing };
    expect(sortHoldings(
      [holding("STURDY"), holding("MIXED"), holding("FRAGILE"), holding("MISSING")],
      records,
      "weakest",
    ).map((row) => row.ticker)).toEqual(["FRAGILE", "MIXED", "STURDY", "MISSING"]);
  });

  it("combines the bucket, durability, and text filters", () => {
    const records = {
      FRAGILE: makeScorecard("FRAGILE", 30, "red"),
      OTHER: makeScorecard("OTHER", 30, "red"),
    };
    const rows = [holding("FRAGILE"), holding("OTHER", "cash")];
    expect(
      filterHoldings(rows, records, {
        bucket: "fits_preference",
        durability: "fragile",
        search: "example company fragile",
      }).map((row) => row.ticker),
    ).toEqual(["FRAGILE"]);
  });

  it("renders reasons, units, periods, and stale provenance without losing the grade word", () => {
    const scorecard = makeScorecard("STURDY", 80, "green");
    const markup = renderToStaticMarkup(
      <ReviewClient
        initialHoldings={[holding("STURDY")]}
        initialInspection={null}
        initialProgress={initialProgress}
        initialQueue={[]}
        initialScorecards={[scorecard]}
        explanationConcurrency={1}
        explanationModel="gemma4:12b"
        explanationPromptVersion="ai10/v1"
      />,
    );

    expect(markup).toContain("80.0 · sturdy");
    expect(markup).toContain("Cash flow is steady</p>");
    expect(markup).toContain("1.2x for 2026");
    expect(markup).toContain("fundamentals fetched January 1, 2026 (stale)");
    expect(markup).toContain("price as of January 2, 2026 (stale)");
    expect(markup).toContain("Historical share prices are not stored, so past valuations cannot be compared");
    expect(markup).toContain("Compute durability scorecards");
    expect(markup).toContain(">Explain</button>");
  });

  it("shows an explicit not-applicable reason for a synthetic fund", () => {
    const notApplicable = makeScorecard("FUND", null, null, "not_applicable");
    const fund = { ...holding("FUND", "diversifiers"), instrumentType: "etf" };
    const markup = renderToStaticMarkup(
      <ReviewClient
        initialHoldings={[fund]}
        initialInspection={null}
        initialProgress={initialProgress}
        initialQueue={[]}
        initialScorecards={[notApplicable]}
        explanationConcurrency={1}
        explanationModel="gemma4:12b"
        explanationPromptVersion="ai10/v1"
      />,
    );

    expect(markup).toContain("Not applicable");
    expect(markup).toContain("Funds do not report company earnings for these tests");
    expect(markup).toContain("An AI explanation is unavailable because this holding does not report company earnings");
    expect(markup).not.toContain(">Explain</button>");
  });

  it("explains why an unscored holding has no AI explanation action", () => {
    const unscored = makeScorecard("GAP", null, null);
    const markup = renderToStaticMarkup(
      <ReviewClient
        initialHoldings={[holding("GAP")]}
        initialInspection={null}
        initialProgress={initialProgress}
        initialQueue={[]}
        initialScorecards={[unscored]}
        explanationConcurrency={1}
        explanationModel="gemma4:12b"
        explanationPromptVersion="ai10/v1"
      />,
    );

    expect(markup).toContain("An AI explanation is unavailable because there is not enough filing data to score this holding");
    expect(markup).toContain("Historical share prices are not stored");
    expect(markup).not.toContain(">Explain</button>");
  });

  it("shows a regenerate action for a saved AI explanation and a retry action for a template", () => {
    const aiExplanation: StoredScorecardExplanation = {
      scorecardId: "scr_demo_SAVED",
      text: "A synthetic explanation that passed validation.",
      source: "ai",
      model: "gemma4:12b",
      promptVersion: "ai10/v1",
      citedFactIds: ["overall:score"],
      numbersVerified: true,
      generatedAt: "2027-01-20T00:00:00.000Z",
      aiUnavailableReason: null,
      fixHint: null,
      auditId: "aic_demo",
    };
    const templateExplanation: StoredScorecardExplanation = {
      ...aiExplanation,
      scorecardId: "scr_demo_TEMPLATE",
      source: "template",
      model: null,
      promptVersion: null,
      text: "A deterministic synthetic fallback.",
      auditId: null,
    };
    const savedMarkup = renderToStaticMarkup(
      <ReviewClient
        initialHoldings={[holding("SAVED")]}
        initialInspection={null}
        initialProgress={initialProgress}
        initialQueue={[]}
        initialScorecards={[{ ...makeScorecard("SAVED", 80, "green"), explanation: aiExplanation }]}
        explanationConcurrency={1}
        explanationModel="gemma4:12b"
        explanationPromptVersion="ai10/v1"
      />,
    );
    const fallbackMarkup = renderToStaticMarkup(
      <ReviewClient
        initialHoldings={[holding("TEMPLATE")]}
        initialInspection={null}
        initialProgress={initialProgress}
        initialQueue={[]}
        initialScorecards={[{ ...makeScorecard("TEMPLATE", 80, "green"), explanation: templateExplanation }]}
        explanationConcurrency={1}
        explanationModel="gemma4:12b"
        explanationPromptVersion="ai10/v1"
      />,
    );

    expect(savedMarkup).toContain(">Regenerate explanation</button>");
    expect(savedMarkup).toContain("A synthetic explanation that passed validation");
    expect(fallbackMarkup).toContain(">Try AI explanation again</button>");
    expect(fallbackMarkup).toContain("A deterministic synthetic fallback");
  });

  it("keeps regeneration available for an outdated saved AI explanation without showing stale text", () => {
    const scorecard = makeScorecard("STALE", 80, "green");
    const staleExplanation: StoredScorecardExplanation = {
      scorecardId: scorecard.scorecardId,
      text: "Outdated synthetic explanation text",
      source: "ai",
      model: "old-synthetic-model",
      promptVersion: "ai10/v0",
      citedFactIds: ["overall:score"],
      numbersVerified: true,
      generatedAt: "2027-01-20T00:00:00.000Z",
      aiUnavailableReason: null,
      fixHint: null,
      auditId: "aic_stale",
    };
    const markup = renderToStaticMarkup(
      <ReviewClient
        initialHoldings={[holding("STALE")]}
        initialInspection={null}
        initialProgress={initialProgress}
        initialQueue={[]}
        initialScorecards={[{ ...scorecard, explanation: staleExplanation }]}
        explanationConcurrency={1}
        explanationModel="gemma4:12b"
        explanationPromptVersion="ai10/v1"
      />,
    );

    expect(markup).toContain(">Regenerate explanation</button>");
    expect(markup).not.toContain("Outdated synthetic explanation text");
  });

  it("queues only stale explanations, weakest first and larger holdings first on ties", () => {
    const fragile = makeScorecard("FRAGILE", 30, "red");
    const sturdy = makeScorecard("STURDY", 80, "green");
    const alreadyExplained = {
      ...makeScorecard("CURRENT", 60, "amber"),
      explanation: {
        scorecardId: "scr_demo_CURRENT",
        text: "Synthetic current explanation.",
        source: "ai" as const,
        model: "gemma4:12b",
        promptVersion: "ai10/v1",
        citedFactIds: ["overall:score"],
        numbersVerified: true,
        generatedAt: "2027-01-20T00:00:00.000Z",
        aiUnavailableReason: null,
        fixHint: null,
        auditId: "aic_demo",
      },
    };
    const outdatedExplanation = {
      ...makeScorecard("OUTDATED", 60, "amber"),
      explanation: {
        scorecardId: "scr_demo_OUTDATED",
        text: "A stale synthetic explanation.",
        source: "ai" as const,
        model: "old-synthetic-model",
        promptVersion: "ai10/v0",
        citedFactIds: ["overall:score"],
        numbersVerified: true,
        generatedAt: "2027-01-20T00:00:00.000Z",
        aiUnavailableReason: null,
        fixHint: null,
        auditId: "aic_stale",
      },
    };
    const queue = prepareExplanationQueue(
      [
        holding("STURDY", "fits_preference", 400),
        holding("CURRENT", "fits_preference", 900),
        holding("FRAGILE", "fits_preference", 100),
        holding("MIXED", "fits_preference", 700),
        holding("OUTDATED", "fits_preference", 1_200),
      ],
      {
        FRAGILE: fragile,
        STURDY: sturdy,
        CURRENT: alreadyExplained,
        MIXED: makeScorecard("MIXED", 55, "amber"),
        OUTDATED: outdatedExplanation,
      },
      "gemma4:12b",
      "ai10/v1",
      123,
    );

    expect(queue).toEqual([
      { ticker: "FRAGILE", queuedAt: 123 },
      { ticker: "MIXED", queuedAt: 123 },
      { ticker: "OUTDATED", queuedAt: 123 },
      { ticker: "STURDY", queuedAt: 123 },
    ]);
  });

  it("honors configured concurrency and processes a manually prioritized item next", async () => {
    const pending: ExplanationQueueItem[] = [
      { ticker: "FIRST", queuedAt: 0 },
      { ticker: "LATER", queuedAt: 0 },
    ];
    const order: string[] = [];
    let active = 0;
    let maxActive = 0;
    await runExplanationQueue(
      pending,
      1,
      async ({ ticker }) => {
        order.push(ticker);
        active += 1;
        maxActive = Math.max(maxActive, active);
        if (ticker === "FIRST") {
          pending.unshift({ ticker: "MANUAL", queuedAt: 1 });
        }
        await new Promise((resolve) => setTimeout(resolve, 1));
        active -= 1;
      },
      new AbortController().signal,
    );

    expect(order).toEqual(["FIRST", "MANUAL", "LATER"]);
    expect(maxActive).toBe(1);
  });

  it("deduplicates repeated manual requests and moves a queued holding ahead of preparation", () => {
    const pending: ExplanationQueueItem[] = [
      { ticker: "BACKGROUND_A", queuedAt: 1 },
      { ticker: "BACKGROUND_B", queuedAt: 2 },
    ];
    const active = new Set(["GENERATING"]);

    expect(prioritizeManualExplanation(pending, active, "BACKGROUND_B", 10)).toBe(false);
    expect(prioritizeManualExplanation(pending, active, "MANUAL", 11)).toBe(true);
    expect(prioritizeManualExplanation(pending, active, "MANUAL", 12)).toBe(false);
    expect(prioritizeManualExplanation(pending, active, "GENERATING", 13)).toBe(false);
    expect(pending).toEqual([
      { ticker: "MANUAL", queuedAt: 11 },
      { ticker: "BACKGROUND_B", queuedAt: 2 },
      { ticker: "BACKGROUND_A", queuedAt: 1 },
    ]);
    expect(queueActivities(pending, active, new Map([["GENERATING", 1000]]))).toEqual({
      GENERATING: { status: "generating", startedAt: 1000 },
      MANUAL: { status: "queued", position: 1 },
      BACKGROUND_B: { status: "queued", position: 2 },
      BACKGROUND_A: { status: "queued", position: 3 },
    });
  });

  it("reports per-holding states and labels while preserving saved text during an error", () => {
    const scorecard = makeScorecard("STATE", 80, "green");
    const aiExplanation: StoredScorecardExplanation = {
      scorecardId: scorecard.scorecardId,
      text: "The previous synthetic explanation remains saved.",
      source: "ai",
      model: "gemma4:12b",
      promptVersion: "ai10/v1",
      citedFactIds: ["overall:score"],
      numbersVerified: true,
      generatedAt: "2027-01-20T00:00:00.000Z",
      aiUnavailableReason: null,
      fixHint: null,
      auditId: "aic_demo",
    };
    const withSavedExplanation = { ...scorecard, explanation: aiExplanation };
    const queued = explanationState(scorecard, { status: "queued", position: 2 }, false);
    const generating = explanationState(
      scorecard,
      { status: "generating", startedAt: 1_000 },
      false,
      4_500,
    );
    const failedRegeneration = explanationState(withSavedExplanation, undefined, true);

    expect(queued).toEqual({ status: "queued", position: 2 });
    expect(explanationActionLabel(queued, null)).toBe("Queued · position 2");
    expect(generating).toEqual({ status: "generating", elapsedSeconds: 3 });
    expect(explanationActionLabel(generating, null)).toBe("Generating · 3s");
    expect(explanationState(withSavedExplanation, undefined, false)).toEqual({ status: "saved" });
    expect(explanationActionLabel(failedRegeneration, aiExplanation)).toBe("Regenerate explanation");
    expect(withSavedExplanation.explanation?.text).toBe("The previous synthetic explanation remains saved.");
    const failedFirstAttempt = explanationState(scorecard, undefined, true);
    expect(failedFirstAttempt).toEqual({ status: "error" });
    expect(explanationActionLabel(failedFirstAttempt, null)).toBe("Try AI explanation again");
    expect(
      explanationState(
        { ...scorecard, explanation: { ...aiExplanation, source: "template", model: null, promptVersion: null } },
        undefined,
        false,
      ),
    ).toEqual({ status: "template_fallback" });
    expect(explanationState(undefined, undefined, false)).toEqual({ status: "not_scored" });
    expect(explanationState(makeScorecard("FUND", null, null, "not_applicable"), undefined, false))
      .toEqual({ status: "not_applicable" });
  });

  it("stops starting queued work after cancellation", async () => {
    const pending: ExplanationQueueItem[] = [
      { ticker: "FIRST", queuedAt: 0 },
      { ticker: "CANCELED", queuedAt: 0 },
    ];
    const controller = new AbortController();
    const processed: string[] = [];
    await runExplanationQueue(
      pending,
      1,
      async ({ ticker }) => {
        processed.push(ticker);
        controller.abort();
      },
      controller.signal,
    );

    expect(processed).toEqual(["FIRST"]);
    expect(pending.map((item) => item.ticker)).toEqual(["CANCELED"]);
  });
});
