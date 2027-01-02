import type { HoldingRow } from "@/domain/conformity/holdings";
import type {
  ScorecardDataGap,
  ScorecardInputValue,
  ScorecardResult,
  ScorecardTestId,
} from "@/domain/fundamentals/scorecard";
import type { ScorecardWithExplanation } from "@/domain/fundamentals/scorecard-store";
import {
  scorecardInputLabel,
  scorecardTestLabel,
  templateScorecardSummary,
} from "@/domain/fundamentals/scorecard-language";

export type DurabilityCategory = "sturdy" | "mixed" | "fragile" | "not_scored";
export type DurabilityFilter = "all" | DurabilityCategory;

export function durabilityCategory(
  scorecard: ScorecardResult | null | undefined,
): DurabilityCategory {
  if (!scorecard || scorecard.status !== "scored" || scorecard.trafficLight === null) {
    return "not_scored";
  }
  switch (scorecard.trafficLight) {
    case "green":
      return "sturdy";
    case "amber":
      return "mixed";
    case "red":
      return "fragile";
  }
}

export function sortHoldings(
  rows: HoldingRow[],
  scorecards: Record<string, ScorecardWithExplanation>,
  order: "largest" | "weakest",
): HoldingRow[] {
  return [...rows].sort((left, right) => {
    if (order === "largest") {
      return right.valueUsdCents - left.valueUsdCents || left.ticker.localeCompare(right.ticker);
    }
    const rank: Record<DurabilityCategory, number> = {
      fragile: 0,
      mixed: 1,
      sturdy: 2,
      not_scored: 3,
    };
    const leftScorecard = scorecards[left.ticker];
    const rightScorecard = scorecards[right.ticker];
    const categoryOrder =
      rank[durabilityCategory(leftScorecard)] - rank[durabilityCategory(rightScorecard)];
    if (categoryOrder !== 0) return categoryOrder;
    if (
      leftScorecard &&
      rightScorecard &&
      leftScorecard.score !== null &&
      rightScorecard.score !== null
    ) {
      const scoreOrder = leftScorecard.score - rightScorecard.score;
      if (scoreOrder !== 0) return scoreOrder;
    }
    return right.valueUsdCents - left.valueUsdCents || left.ticker.localeCompare(right.ticker);
  });
}

export function filterHoldings(
  rows: HoldingRow[],
  scorecards: Record<string, ScorecardWithExplanation>,
  options: {
    bucket: string;
    durability: DurabilityFilter;
    search: string;
  },
): HoldingRow[] {
  const needle = options.search.trim().toLowerCase();
  return rows.filter((row) => {
    if (options.bucket !== "all" && row.bucket !== options.bucket) return false;
    if (
      options.durability !== "all" &&
      durabilityCategory(scorecards[row.ticker]) !== options.durability
    ) {
      return false;
    }
    if (needle === "") return true;
    return row.ticker.toLowerCase().includes(needle) || row.investmentName.toLowerCase().includes(needle);
  });
}

const WORDS = ["zero", "one", "two", "three", "four", "five"];

export function confidencePhrase(scorecard: ScorecardResult): string {
  const { scoredTestCount, totalTestCount } = scorecard.confidenceInputs;
  const scored = WORDS[scoredTestCount] ?? String(scoredTestCount);
  const total = WORDS[totalTestCount] ?? String(totalTestCount);
  return `Based on ${scored} of ${total} tests`;
}

export function inputLabel(name: string): string {
  return scorecardInputLabel(name);
}

function trimNumber(value: number): string {
  return value.toLocaleString("en-US", { maximumFractionDigits: 2 });
}

export function inputValue(input: ScorecardInputValue): string {
  if (input.value === null) return "Not available";
  if (typeof input.value === "string") return input.value;
  switch (input.unit) {
    case "usd_cents":
      return (input.value / 100).toLocaleString("en-US", { style: "currency", currency: "USD" });
    case "usd_per_share":
      return `${input.value.toLocaleString("en-US", { style: "currency", currency: "USD" })} per share`;
    case "pct":
      return `${trimNumber(input.value)}%`;
    case "ratio":
      return `${trimNumber(input.value)}x`;
    case "years":
      return `${trimNumber(input.value)} ${input.value === 1 ? "year" : "years"}`;
    default:
      return trimNumber(input.value);
  }
}

export function inputPeriod(period: string | null): string | null {
  if (!period) return null;
  const years = [...new Set(period.match(/\b(?:19|20)\d{2}\b/g) ?? [])];
  if (years.length === 0) return null;
  if (years.length === 1) return `for ${years[0]}`;
  return `for ${years[0]}–${years.at(-1)}`;
}

export function gapMessage(gap: ScorecardDataGap): string {
  switch (gap.code) {
    case "fundamentals_unavailable":
      return "No SEC filing record is available for this ticker";
    case "foreign_filer_partial_evidence":
      return "This is a foreign filer, so the available filing evidence is partial";
    case "price_history_unavailable":
      return "Historical share prices are not stored, so past valuations cannot be compared";
    case "invalid_denominator":
      return "The available values do not support a meaningful comparison";
    case "minimum_scored_tests_not_met":
      return "There is not enough scored evidence to calculate an overall score";
    case "required_concept_unavailable":
      return `${labelForTest(gap.testId)} needs filing facts that are not available`;
    default:
      return gap.reason.replace(/[.!?]+$/, "");
  }
}

export function labelForTest(id: string): string {
  const known: Record<string, ScorecardTestId> = {
    debt: "debt",
    cash: "cash",
    roic: "roic",
    stability: "stability",
    valuation: "valuation",
  };
  return known[id] ? scorecardTestLabel(known[id]!) : "This test";
}

export function scorecardTemplateSummary(scorecard: ScorecardResult): string {
  return templateScorecardSummary(scorecard);
}

export function formatDate(value: string | null): string | null {
  if (!value) return null;
  const date = value.slice(0, 10);
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!match) return value;
  const monthNames = [
    "January", "February", "March", "April", "May", "June",
    "July", "August", "September", "October", "November", "December",
  ];
  return `${monthNames[Number(match[2]) - 1]} ${Number(match[3])}, ${match[1]}`;
}

export function isStale(
  date: string | null,
  budgetDays: number,
  computedAt: string,
): boolean {
  if (!date) return true;
  const ageDays =
    (new Date(computedAt).getTime() - new Date(date).getTime()) / 86_400_000;
  return !Number.isFinite(ageDays) || ageDays > budgetDays;
}
