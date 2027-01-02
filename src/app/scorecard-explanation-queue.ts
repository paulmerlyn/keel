import type { HoldingRow } from "@/domain/conformity/holdings";
import type {
  ScorecardWithExplanation,
  StoredScorecardExplanation,
} from "@/domain/fundamentals/scorecard-store";
import { explanationMatchesModelAndPrompt } from "@/domain/fundamentals/scorecard-explanation-version";
import { sortHoldings } from "./scorecard-display";

export interface ExplanationQueueItem {
  ticker: string;
  queuedAt: number;
}

export type ExplanationActivity =
  | { status: "queued"; position: number }
  | { status: "generating"; startedAt: number };

export type ExplanationState =
  | { status: "idle" }
  | { status: "queued"; position: number }
  | { status: "generating"; elapsedSeconds: number }
  | { status: "saved" }
  | { status: "template_fallback" }
  | { status: "error" }
  | { status: "not_scored" }
  | { status: "not_applicable" };

export function prioritizeManualExplanation(
  pending: ExplanationQueueItem[],
  active: Set<string>,
  ticker: string,
  now = Date.now(),
): boolean {
  if (active.has(ticker)) return false;
  const queuedIndex = pending.findIndex((item) => item.ticker === ticker);
  if (queuedIndex >= 0) {
    const [queued] = pending.splice(queuedIndex, 1);
    if (queued) pending.unshift(queued);
    return false;
  }
  pending.unshift({ ticker, queuedAt: now });
  return true;
}

export function queueActivities(
  pending: ExplanationQueueItem[],
  active: Set<string>,
  startedAt: Map<string, number>,
): Record<string, ExplanationActivity> {
  const activities: Record<string, ExplanationActivity> = {};
  for (const ticker of active) {
    activities[ticker] = {
      status: "generating",
      startedAt: startedAt.get(ticker) ?? Date.now(),
    };
  }
  pending.forEach(({ ticker }, index) => {
    if (!active.has(ticker)) activities[ticker] = { status: "queued", position: index + 1 };
  });
  return activities;
}

export function explanationState(
  scorecard: ScorecardWithExplanation | undefined,
  activity: ExplanationActivity | undefined,
  hasError: boolean,
  now = Date.now(),
): ExplanationState {
  if (!scorecard) return { status: "not_scored" };
  if (scorecard.status === "not_applicable") return { status: "not_applicable" };
  if (scorecard.status !== "scored" || scorecard.score === null) {
    return { status: "not_scored" };
  }
  if (activity?.status === "queued") {
    return { status: "queued", position: activity.position };
  }
  if (activity?.status === "generating") {
    return {
      status: "generating",
      elapsedSeconds: Math.max(0, Math.floor((now - activity.startedAt) / 1000)),
    };
  }
  if (hasError) return { status: "error" };
  if (scorecard.explanation?.source === "ai") return { status: "saved" };
  if (scorecard.explanation?.source === "template") return { status: "template_fallback" };
  return { status: "idle" };
}

export function explanationActionLabel(
  state: ExplanationState,
  explanation: StoredScorecardExplanation | null,
): string {
  if (state.status === "queued") return `Queued · position ${state.position}`;
  if (state.status === "generating") return `Generating · ${state.elapsedSeconds}s`;
  if (explanation?.source === "ai") return "Regenerate explanation";
  if (explanation?.source === "template" || state.status === "error") {
    return "Try AI explanation again";
  }
  return "Explain";
}

export function prepareExplanationQueue(
  holdings: HoldingRow[],
  scorecards: Record<string, ScorecardWithExplanation>,
  model: string,
  promptVersion: string,
  now = Date.now(),
): ExplanationQueueItem[] {
  return sortHoldings(holdings, scorecards, "weakest")
    .filter((holding) => {
      const scorecard = scorecards[holding.ticker];
      return (
        scorecard?.status === "scored" &&
        scorecard.score !== null &&
        !explanationMatchesModelAndPrompt(scorecard.explanation, model, promptVersion)
      );
    })
    .map(({ ticker }) => ({ ticker, queuedAt: now }));
}

export async function runExplanationQueue(
  pending: ExplanationQueueItem[],
  concurrency: number,
  worker: (item: ExplanationQueueItem) => Promise<void>,
  signal: AbortSignal,
): Promise<void> {
  const runWorker = async () => {
    while (!signal.aborted) {
      const item = pending.shift();
      if (!item) return;
      await worker(item);
    }
  };
  await Promise.all(
    Array.from({ length: Math.max(1, Math.min(4, Math.floor(concurrency))) }, runWorker),
  );
}
