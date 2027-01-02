import type { ScorecardResult, ScorecardTestId } from "./scorecard";

export const SCORECARD_TEST_LABELS: Record<ScorecardTestId, string> = {
  debt: "Debt load",
  cash: "Cash generation",
  roic: "Return on capital",
  stability: "Earnings stability",
  valuation: "Valuation",
};

export function scorecardTestLabel(id: ScorecardTestId): string {
  return SCORECARD_TEST_LABELS[id];
}

export function scorecardInputLabel(value: string): string {
  const names: Record<string, string> = {
    netDebtToEbitda: "Net debt to EBITDA",
    interestCoverage: "Interest coverage",
    fcfMargin: "Free cash flow margin",
    fcfConversion: "Free cash flow conversion",
    roic: "Return on invested capital",
    trailingPe: "Current price-to-earnings ratio",
    dilutedEps: "Diluted earnings per share",
    annualObservationCount: "Annual observations",
    lossYears: "Years with a loss",
    variability: "Earnings variability",
    effectiveTaxRate: "Effective tax rate",
  };
  if (names[value]) return names[value];
  return value
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/^./, (letter) => letter.toUpperCase());
}

function joinLabels(labels: string[]): string {
  if (labels.length === 2) return `${labels[0]} and ${labels[1]}`;
  return `${labels.slice(0, -1).join(", ")}, and ${labels.at(-1)}`;
}

export function templateScorecardSummary(scorecard: ScorecardResult): string {
  const scored = scorecard.tests.filter(
    (test) => test.status === "scored" && test.score !== null,
  );
  if (scored.length === 0) {
    return scorecard.status === "not_applicable"
      ? "No earnings-durability tests apply to this holding"
      : "There is not enough scored evidence for a summary yet";
  }
  if (scored.length === 1) {
    return `${SCORECARD_TEST_LABELS[scored[0]!.id]} is the only scored area; the other tests need more data`;
  }

  const scores = scored.map((test) => test.score!);
  const highest = Math.max(...scores);
  const lowest = Math.min(...scores);
  if (highest === lowest) return "All scored areas have the same result";

  const strongest = scored
    .filter((test) => test.score === highest)
    .map((test) => SCORECARD_TEST_LABELS[test.id]);
  const weakest = scored
    .filter((test) => test.score === lowest)
    .map((test) => SCORECARD_TEST_LABELS[test.id]);
  const strongestText =
    strongest.length === 1
      ? `${strongest[0]} is the strongest area`
      : `${joinLabels(strongest)} share the strongest results`;
  const weakestText =
    weakest.length === 1
      ? `${weakest[0]} has the lowest score`
      : `${joinLabels(weakest)} share the lowest scores`;
  return `${strongestText}; ${weakestText}`;
}
