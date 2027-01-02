"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { HoldingRow } from "@/domain/conformity/holdings";
import type { EvalInspection } from "@/domain/conformity/eval-inspection";
import type {
  ScorecardResult,
  ScorecardTrafficLight,
  ScorecardTestResult,
} from "@/domain/fundamentals/scorecard";
import type {
  ScorecardWithExplanation,
  StoredScorecard,
  StoredScorecardExplanation,
} from "@/domain/fundamentals/scorecard-store";
import { explanationMatchesModelAndPrompt } from "@/domain/fundamentals/scorecard-explanation-version";
import { BucketBadge, bucketLabel } from "../bucket-badge";
import { HelpTip } from "../help-tip";
import { withoutTrailingPeriod } from "../ui-copy";
import {
  confidencePhrase,
  durabilityCategory,
  filterHoldings,
  formatDate,
  gapMessage,
  inputLabel,
  inputPeriod,
  inputValue,
  isStale,
  labelForTest,
  scorecardTemplateSummary,
  sortHoldings,
  type DurabilityFilter,
} from "../scorecard-display";
import {
  explanationActionLabel,
  explanationState,
  prepareExplanationQueue,
  prioritizeManualExplanation,
  queueActivities,
  runExplanationQueue,
  type ExplanationActivity,
  type ExplanationQueueItem,
} from "../scorecard-explanation-queue";

function currentTimeMs(): number {
  return Date.now();
}

export interface QueueItem {
  reviewId: string;
  ticker: string;
  investmentName: string;
  instrumentType: string;
  currentBucket: string;
  reason: string;
  valueUsdCents: number;
  weightPct: number;
  /** AI-1's suggested bucket, when the model produced one. */
  aiSuggestion?: string | null;
  confidence?: number | null;
  evidence?: Array<{ claim: string; source: string }>;
  counterEvidence?: Array<{ claim: string; source: string }>;
}

/** Plain-English reason review was forced, from the stored queue reason. */
function reviewReasonText(reason: string): string {
  switch (reason) {
    case "data_gap":
      return "A required fundamentals fact is missing, so AI-1 could not make a reliable bucket decision";
    case "stale_data":
      return "The fundamentals or share price are older than Keel's freshness limit";
    case "pe_near_ceiling":
      return "The trailing P/E is close to the configured ceiling, so this holding needs a closer look";
    case "negative_earnings":
      return "Earnings are negative, so a valuation multiple cannot give a reliable comparison";
    case "foreign_filer":
      return "This company files outside the U.S., and the available filing evidence is partial";
    case "low_confidence":
      return "AI-1's confidence is below the level Keel accepts automatically";
    case "invalid_ai_output":
      return "AI-1's response did not pass validation, so Keel did not use it";
    case "ai_unavailable":
      return "The local AI model is unavailable, so this holding needs your judgment";
    case "model_requested_review":
      return "AI-1 asked for your judgment on this holding";
    default:
      return "No reliable classification is available, so this holding needs your judgment";
  }
}

function methodLabel(method: string): string {
  switch (method) {
    case "user_override":
      return "User override";
    case "deterministic_rule":
      return "Deterministic rule";
    case "registry_hint":
      return "Registry hint";
    case "ai":
      return "AI-1 classification";
    default:
      return "Not classified";
  }
}

export interface ReviewProgress {
  total: number;
  manualLabels: number;
  deterministic: number;
  registryHints: number;
  ai: number;
  unclassified: number;
  classifiedWeightPct: number;
}

interface ExplanationQueueSession {
  controller: AbortController;
  pending: ExplanationQueueItem[];
  active: Set<string>;
  startedAt: Map<string, number>;
  tickers: Set<string>;
  kind: "prepare" | "manual";
  completed: number;
  total: number;
  failures: number;
}

/**
 * Plain-English progress. When nothing is waiting it says so, rather than
 * reporting a manual-label count that reads like unfinished work.
 */
function progressSummary(progress: ReviewProgress): string {
  if (progress.total === 0) return "No holdings are stored yet";
  const parts = [
    `${progress.manualLabels} by you`,
    `${progress.deterministic} by rule`,
    ...(progress.registryHints > 0 ? [`${progress.registryHints} by registry hint`] : []),
  ].join(", ");
  if (progress.unclassified === 0) {
    return `All ${progress.total} holdings are classified: ${parts}`;
  }
  return `${progress.unclassified} of ${progress.total} holdings still need a bucket. ${parts}`;
}

const BUCKETS = [
  { value: "fits_preference", label: "Fits preference" },
  { value: "quality_expensive", label: "Quality but expensive" },
  { value: "diversifiers", label: "Diversifiers" },
  { value: "speculative_tail", label: "Speculative tail" },
  { value: "cash", label: "Cash" },
];

function formatUsd(cents: number): string {
  return (cents / 100).toLocaleString("en-US", { style: "currency", currency: "USD" });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isStoredScorecard(value: unknown): value is StoredScorecard {
  return (
    isRecord(value) &&
    typeof value.scorecardId === "string" &&
    typeof value.ticker === "string" &&
    (value.status === "scored" || value.status === "data_gap" || value.status === "not_applicable") &&
    Array.isArray(value.tests) &&
    Array.isArray(value.dataGaps)
  );
}

function isStoredExplanation(value: unknown): value is StoredScorecardExplanation {
  return (
    isRecord(value) &&
    typeof value.scorecardId === "string" &&
    typeof value.text === "string" &&
    (value.source === "ai" || value.source === "template") &&
    Array.isArray(value.citedFactIds) &&
    typeof value.numbersVerified === "boolean" &&
    typeof value.generatedAt === "string"
  );
}

function trafficWord(light: ScorecardResult["trafficLight"]): string {
  switch (light) {
    case "green":
      return "sturdy";
    case "amber":
      return "mixed";
    case "red":
      return "fragile";
    default:
      return "not scored";
  }
}

function notApplicableReason(instrumentType: string): string {
  if (instrumentType === "money_market_fund") {
    return "Money-market funds do not report company earnings";
  }
  if (instrumentType === "etf_gold") {
    return "Gold funds do not have company earnings to score";
  }
  if (instrumentType.startsWith("etf") || instrumentType.endsWith("_fund")) {
    return "Funds do not report company earnings for these tests";
  }
  return "This holding does not have reportable company earnings";
}

function freshnessText(scorecard: ScorecardResult): string {
  const { fundamentalsFetchedAt, priceDate } = scorecard.provenance;
  const { fundamentalsFreshness, fundamentalsFreshnessBudgetDays, priceFreshness, priceFreshnessBudgetDays } =
    scorecard.confidenceInputs;
  const computedAt = scorecard.computedAt;
  const fundamentalsDate = formatDate(fundamentalsFetchedAt);
  const priceAsOf = formatDate(priceDate);
  const fundamentalsStale =
    fundamentalsFreshness === 0 ||
    isStale(fundamentalsFetchedAt, fundamentalsFreshnessBudgetDays, computedAt);
  const priceStale =
    priceFreshness === 0 || isStale(priceDate, priceFreshnessBudgetDays, computedAt);
  const parts = [`Computed ${formatDate(computedAt) ?? computedAt}`];
  parts.push(
    fundamentalsDate
      ? `fundamentals fetched ${fundamentalsDate}${fundamentalsStale ? " (stale)" : ""}`
      : "fundamentals unavailable",
  );
  parts.push(
    priceAsOf
      ? `price as of ${priceAsOf}${priceStale ? " (stale)" : ""}`
      : "price unavailable",
  );
  return parts.join(" · ");
}

function trafficClass(light: ScorecardTrafficLight | null): string {
  if (light === "green") return "traffic-green";
  if (light === "amber") return "traffic-amber";
  if (light === "red") return "traffic-red";
  return "traffic-none";
}

function parseDurabilityFilter(value: string): DurabilityFilter {
  return value === "sturdy" ||
    value === "mixed" ||
    value === "fragile" ||
    value === "not_scored"
    ? value
    : "all";
}

function parseSortOrder(value: string): "largest" | "weakest" {
  return value === "weakest" ? "weakest" : "largest";
}

function testLightClass(test: ScorecardTestResult): string {
  return trafficClass(test.trafficLight);
}

function DurabilityDetails({
  scorecard,
}: {
  scorecard: ScorecardWithExplanation;
}) {
  return (
    <details className="durability-details">
      <summary>Details</summary>
      <div className="durability-test-list">
        {scorecard.tests.map((test) => (
          <section className="durability-test" key={test.id}>
            <div className="durability-test-heading">
              <h4>
                {labelForTest(test.id)}
                <HelpTip
                  label={labelForTest(test.id)}
                  topic={
                    test.id === "debt"
                      ? "debtLoad"
                      : test.id === "cash"
                        ? "cashGeneration"
                        : test.id === "roic"
                          ? "returnOnCapital"
                          : test.id === "stability"
                            ? "earningsStability"
                            : "valuationTest"
                  }
                />
              </h4>
              <span className={`durability-test-score ${testLightClass(test)}`}>
                {test.score === null ? "Not scored" : `${test.score.toFixed(1)} · ${trafficWord(test.trafficLight)}`}
              </span>
            </div>
            {test.score !== null ? (
              <div
                aria-label={`${labelForTest(test.id)} score ${test.score.toFixed(1)} out of 100`}
                className="durability-bar"
                role="img"
              >
                <span
                  className={`durability-bar-fill ${testLightClass(test)}`}
                  style={{ width: `${Math.max(0, Math.min(100, test.score))}%` }}
                />
              </div>
            ) : null}
            <p className="durability-reason">{withoutTrailingPeriod(test.reason)}</p>
            {test.inputs.length > 0 ? (
              <dl className="durability-inputs">
                {test.inputs.map((input, index) => (
                  <div key={`${input.name}-${index}`}>
                    <dt>{inputLabel(input.name)}</dt>
                    <dd>
                      {inputValue(input)}
                      {inputPeriod(input.period) ? ` ${inputPeriod(input.period)}` : ""}
                    </dd>
                  </div>
                ))}
              </dl>
            ) : null}
          </section>
        ))}
      </div>

      {scorecard.dataGaps.length > 0 ? (
        <div className="durability-gaps">
          <h4>
            Data gaps
            <HelpTip label="Data gap or foreign filer" topic="dataGap" />
          </h4>
          <ul className="callout-list small-text">
            {scorecard.dataGaps.map((gap, index) => (
              <li key={`${gap.code}-${gap.testId}-${index}`}>{gapMessage(gap)}</li>
            ))}
          </ul>
        </div>
      ) : null}

    </details>
  );
}

function ExplanationControl({
  scorecard,
  instrumentType,
  explanationModel,
  explanationPromptVersion,
  activity,
  error,
  now,
  onExplain,
}: {
  scorecard: ScorecardWithExplanation;
  instrumentType: string;
  explanationModel: string;
  explanationPromptVersion: string;
  activity: ExplanationActivity | undefined;
  error: string | null;
  now: number;
  onExplain: () => void;
}) {
  const explanation = scorecard.explanation;
  const visibleExplanation =
    explanation?.source === "template" ||
    explanationMatchesModelAndPrompt(
      explanation,
      explanationModel,
      explanationPromptVersion,
    )
      ? explanation
      : null;
  const state = explanationState(scorecard, activity, error !== null, now);
  const unavailableCopy =
    scorecard.status === "not_applicable"
      ? "An AI explanation is unavailable because this holding does not report company earnings"
      : "An AI explanation is unavailable because there is not enough filing data to score this holding";
  const unavailableReason =
    scorecard.status === "not_applicable"
      ? notApplicableReason(instrumentType)
      : scorecard.dataGaps[0]
        ? gapMessage(scorecard.dataGaps[0])
        : "Compute a durability scorecard with enough filing data first";

  if (state.status === "not_applicable" || state.status === "not_scored") {
    return (
      <div className="scorecard-explanation">
        <p className="small-text">{unavailableCopy}</p>
        <p className="callout-detail">{unavailableReason}</p>
      </div>
    );
  }

  return (
    <div className="scorecard-explanation">
      <button
        aria-label={`${explanationActionLabel(state, explanation)} for ${scorecard.ticker}`}
        className="button button-secondary"
        disabled={state.status === "queued" || state.status === "generating"}
        onClick={onExplain}
        type="button"
      >
        {explanationActionLabel(state, explanation)}
      </button>
      {state.status === "queued" ? (
        <p className="small-text" role="status">
          Waiting in the explanation queue at position {state.position}
        </p>
      ) : state.status === "generating" ? (
        <p className="small-text" role="status">
          Generating this explanation · {state.elapsedSeconds}s elapsed
        </p>
      ) : null}
      {error ? (
        <p className="alert alert-danger" role="alert">{withoutTrailingPeriod(error)}</p>
      ) : null}
      {visibleExplanation ? (
        <div aria-live="polite" className="ai-evidence">
          <p>{visibleExplanation.text}</p>
          <p className="small-text">
            {visibleExplanation.source === "ai"
              ? `AI explanation · ${visibleExplanation.model ?? "local model"} · ${visibleExplanation.promptVersion ?? ""}`
              : "Template explanation"}
          </p>
          {visibleExplanation.aiUnavailableReason ? (
            <p className="callout-detail">
              {visibleExplanation.aiUnavailableReason}
              {visibleExplanation.fixHint ? ` ${visibleExplanation.fixHint}` : ""}
            </p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function DurabilityPanel({
  scorecard,
  instrumentType,
  explanationModel,
  explanationPromptVersion,
  explanationActivity,
  explanationError,
  now,
  onExplain,
}: {
  scorecard: ScorecardWithExplanation | undefined;
  instrumentType: string;
  explanationModel: string;
  explanationPromptVersion: string;
  explanationActivity: ExplanationActivity | undefined;
  explanationError: string | null;
  now: number;
  onExplain: () => void;
}) {
  if (!scorecard) {
    return (
      <div className="durability-summary durability-not-scored">
        <p className="durability-status">
          <strong>Durability</strong>
          <span>Not scored yet</span>
          <HelpTip label="Durability score" topic="durabilityScore" />
        </p>
        <p className="small-text">Use Compute durability scorecards to grade this holding</p>
        <p className="small-text">An AI explanation is available after a scorecard is computed</p>
      </div>
    );
  }

  const category = durabilityCategory(scorecard);
  const status =
    scorecard.status === "not_applicable"
      ? "Not applicable"
      : scorecard.score === null
        ? "Not enough data"
        : trafficWord(scorecard.trafficLight);

  return (
    <div className={`durability-summary durability-${category.replace("_", "-")}`}>
      <p className="durability-status">
        <strong>Durability</strong>
        <HelpTip label="Durability score" topic="durabilityScore" />
        <span className={`durability-grade ${trafficClass(scorecard.trafficLight)}`}>
          {scorecard.score === null ? status : `${scorecard.score.toFixed(1)} · ${status}`}
        </span>
        <HelpTip label="Sturdy, mixed, or fragile" topic="durabilityTrafficLight" />
      </p>
      <p className="durability-summary-text">{scorecardTemplateSummary(scorecard)}</p>
      {scorecard.status === "not_applicable" ? (
        <p className="small-text">{notApplicableReason(instrumentType)}</p>
      ) : scorecard.score === null && scorecard.dataGaps[0] ? (
        <p className="small-text">{gapMessage(scorecard.dataGaps[0])}</p>
      ) : null}
      <p className="small-text durability-metadata">
        {confidencePhrase(scorecard)} <HelpTip label="Confidence" topic="durabilityConfidence" />
      </p>
      <p className="small-text durability-metadata">{freshnessText(scorecard)}</p>
      {scorecard.score !== null ? (
        <ExplanationControl
          activity={explanationActivity}
          error={explanationError}
          explanationModel={explanationModel}
          explanationPromptVersion={explanationPromptVersion}
          instrumentType={instrumentType}
          now={now}
          onExplain={onExplain}
          scorecard={scorecard}
        />
      ) : (
        <ExplanationControl
          activity={undefined}
          error={explanationError}
          explanationModel={explanationModel}
          explanationPromptVersion={explanationPromptVersion}
          instrumentType={instrumentType}
          now={now}
          onExplain={onExplain}
          scorecard={scorecard}
        />
      )}
      <DurabilityDetails scorecard={scorecard} />
    </div>
  );
}

export function ReviewClient({
  initialQueue,
  initialProgress,
  initialHoldings,
  initialScorecards,
  initialInspection,
  explanationConcurrency,
  explanationModel,
  explanationPromptVersion,
}: {
  initialQueue: QueueItem[];
  initialProgress: ReviewProgress;
  initialHoldings: HoldingRow[];
  initialScorecards: ScorecardWithExplanation[];
  initialInspection: EvalInspection | null;
  explanationConcurrency: number;
  explanationModel: string;
  explanationPromptVersion: string;
}) {
  const [queue, setQueue] = useState<QueueItem[]>(initialQueue);
  const [progress, setProgress] = useState<ReviewProgress>(initialProgress);
  const [holdings, setHoldings] = useState<HoldingRow[]>(initialHoldings);
  const [scorecards, setScorecards] = useState<Record<string, ScorecardWithExplanation>>(() =>
    Object.fromEntries(
      initialScorecards.map((scorecard) => [scorecard.ticker, scorecard]),
    ),
  );
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [message, setMessage] = useState<string | null>(null);
  const [scorecardMessage, setScorecardMessage] = useState<string | null>(null);
  const [busyTicker, setBusyTicker] = useState<string | null>(null);
  const [bucketFilter, setBucketFilter] = useState<string>("all");
  const [durabilityFilter, setDurabilityFilter] = useState<DurabilityFilter>("all");
  const [sortOrder, setSortOrder] = useState<"largest" | "weakest">("largest");
  const [search, setSearch] = useState("");
  const [inspectionFilter, setInspectionFilter] = useState<string>("all");
  const [computing, setComputing] = useState(false);
  const [computeProgress, setComputeProgress] = useState<{ completed: number; total: number } | null>(null);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [explanationActivities, setExplanationActivities] = useState<
    Record<string, ExplanationActivity>
  >({});
  const [explanationClock, setExplanationClock] = useState(() => currentTimeMs());
  const [explanationErrors, setExplanationErrors] = useState<Record<string, string>>({});
  const [explanationQueueProgress, setExplanationQueueProgress] = useState<{ completed: number; total: number } | null>(null);
  const [explanationQueueElapsed, setExplanationQueueElapsed] = useState(0);
  const [explanationQueueMessage, setExplanationQueueMessage] = useState<string | null>(null);
  const [explanationQueueKind, setExplanationQueueKind] = useState<"prepare" | "manual" | null>(null);
  const explanationQueueRef = useRef<ExplanationQueueSession | null>(null);
  const explanationQueueActive = explanationQueueProgress !== null;

  useEffect(() => {
    if (!computing) return;
    const timer = setInterval(() => setElapsedSeconds((seconds) => seconds + 1), 1000);
    return () => clearInterval(timer);
  }, [computing]);

  useEffect(() => {
    if (!explanationQueueActive) return;
    const timer = setInterval(() => {
      setExplanationQueueElapsed((seconds) => seconds + 1);
      setExplanationClock(currentTimeMs());
    }, 1000);
    return () => clearInterval(timer);
  }, [explanationQueueActive]);

  function syncExplanationActivities(session: ExplanationQueueSession) {
    const activities = queueActivities(session.pending, session.active, session.startedAt);
    setExplanationActivities((current) => {
      const next = { ...current };
      for (const ticker of session.tickers) delete next[ticker];
      return { ...next, ...activities };
    });
  }

  async function refresh() {
    const response = await fetch("/api/v1/classifications/review");
    if (!response.ok) return;
    const body = await response.json();
    setQueue(body.queue as QueueItem[]);
    if (body.progress) setProgress(body.progress as ReviewProgress);
  }

  async function label(ticker: string, bucket: string) {
    setBusyTicker(ticker);
    setMessage(null);
    try {
      const response = await fetch(`/api/v1/classifications/${ticker}/override`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ bucket, reason: reasons[ticker] ?? "" }),
      });
      const body = await response.json();
      if (!response.ok) {
        setMessage(body?.error?.message ?? "The override could not be saved");
        return;
      }
      // The saved card leaves the list immediately, and the holdings row
      // reflects the new bucket without a stale read.
      setQueue((current) => current.filter((item) => item.ticker !== ticker));
      setHoldings((current) =>
        current.map((row) =>
          row.ticker === ticker
            ? { ...row, bucket, method: "user_override", needsDecision: false }
            : row,
        ),
      );
      await refresh();
    } finally {
      setBusyTicker(null);
    }
  }

  async function computeDurability() {
    const tickers = holdings.map((row) => row.ticker);
    setScorecardMessage(null);
    if (tickers.length === 0) {
      setScorecardMessage("There are no holdings to score");
      return;
    }

    setComputing(true);
    setElapsedSeconds(0);
    setComputeProgress({ completed: 0, total: tickers.length });
    const failures: string[] = [];
    let saved = 0;
    try {
      for (const [index, ticker] of tickers.entries()) {
        setComputeProgress({ completed: index, total: tickers.length });
        try {
          const response = await fetch("/api/v1/scorecards", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ ticker }),
          });
          let body: unknown;
          try {
            body = await response.json();
          } catch {
            failures.push(`${ticker}: Keel returned an unreadable response`);
            continue;
          }
          if (!response.ok) {
            const errorMessage =
              isRecord(body) && isRecord(body.error) && typeof body.error.message === "string"
                ? body.error.message
                : "The scorecard could not be computed";
            failures.push(`${ticker}: ${errorMessage}`);
            continue;
          }
          if (!isStoredScorecard(body)) {
            failures.push(`${ticker}: Keel returned an invalid scorecard`);
            continue;
          }
          const stored: ScorecardWithExplanation = { ...body, explanation: null };
          setScorecards((current) => ({ ...current, [ticker]: stored }));
          saved += 1;
        } catch {
          failures.push(`${ticker}: The request failed; check the connection and retry`);
        }
      }
    } finally {
      setComputing(false);
      setComputeProgress(null);
    }
    setScorecardMessage(
      failures.length > 0
        ? `${saved} scorecards saved; ${failures.length} could not be computed. ${failures[0]}`
        : `${saved} durability scorecards computed and saved`,
    );
  }

  async function requestExplanation(
    ticker: string,
    signal: AbortSignal,
    queuedAt: number,
  ): Promise<boolean> {
    const scorecardId = scorecards[ticker]?.scorecardId;
    if (!scorecardId) return false;
    setExplanationErrors((current) => ({ ...current, [ticker]: "" }));
    try {
      const response = await fetch(
        `/api/v1/scorecards/${encodeURIComponent(ticker)}/explanation`,
        {
          method: "POST",
          headers: {
            "x-keel-queue-wait-ms": String(currentTimeMs() - queuedAt),
            "x-keel-regenerate": "true",
          },
          signal,
        },
      );
      let body: unknown;
      try {
        body = await response.json();
      } catch {
        if (!signal.aborted) {
          setExplanationErrors((current) => ({ ...current, [ticker]: "Keel returned an unreadable response" }));
        }
        return false;
      }
      if (!response.ok) {
        const errorObject = isRecord(body) && isRecord(body.error) ? body.error : null;
        const message =
          errorObject && typeof errorObject.message === "string"
            ? errorObject.message
            : "The explanation could not be generated";
        const fixHint =
          errorObject &&
          isRecord(errorObject.details) &&
          typeof errorObject.details.fixHint === "string"
            ? errorObject.details.fixHint
            : "";
        if (!signal.aborted) {
          setExplanationErrors((current) => ({
            ...current,
            [ticker]: [message, fixHint].filter(Boolean).join(" "),
          }));
        }
        return false;
      }
      if (
        !isStoredExplanation(body) ||
        body.scorecardId !== scorecardId
      ) {
        if (!signal.aborted) {
          setExplanationErrors((current) => ({
            ...current,
            [ticker]: "Keel returned an invalid explanation",
          }));
        }
        return false;
      }
      setScorecards((current) => {
        if (current[ticker]?.scorecardId !== scorecardId || body.scorecardId !== scorecardId) {
          return current;
        }
        return {
          ...current,
          [ticker]: { ...current[ticker]!, explanation: body },
        };
      });
      return true;
    } catch {
      if (signal.aborted) return false;
      setExplanationErrors((current) => ({
        ...current,
        [ticker]: "The request failed; check the connection and retry",
      }));
      return false;
    }
  }

  function startExplanationQueue(
    items: ExplanationQueueItem[],
    kind: "prepare" | "manual",
  ) {
    if (items.length === 0 || explanationQueueRef.current) return;
    const session: ExplanationQueueSession = {
      controller: new AbortController(),
      pending: items,
      active: new Set(),
      startedAt: new Map(),
      tickers: new Set(items.map(({ ticker }) => ticker)),
      kind,
      completed: 0,
      total: items.length,
      failures: 0,
    };
    explanationQueueRef.current = session;
    syncExplanationActivities(session);
    setExplanationQueueKind(kind);
    setExplanationQueueMessage(null);
    setExplanationQueueElapsed(0);
    setExplanationQueueProgress({ completed: 0, total: session.total });

    void runExplanationQueue(
      session.pending,
      explanationConcurrency,
      async (item) => {
        session.active.add(item.ticker);
        session.startedAt.set(item.ticker, currentTimeMs());
        syncExplanationActivities(session);
        const succeeded = await requestExplanation(
          item.ticker,
          session.controller.signal,
          item.queuedAt,
        );
        if (!succeeded && !session.controller.signal.aborted) session.failures += 1;
        session.active.delete(item.ticker);
        session.startedAt.delete(item.ticker);
        syncExplanationActivities(session);
        if (!session.controller.signal.aborted) {
          session.completed += 1;
          setExplanationQueueProgress({
            completed: session.completed,
            total: session.total,
          });
        }
      },
      session.controller.signal,
    ).then(() => {
      if (explanationQueueRef.current !== session) return;
      explanationQueueRef.current = null;
      setExplanationActivities((current) => {
        const next = { ...current };
        for (const ticker of session.tickers) delete next[ticker];
        return next;
      });
      setExplanationQueueKind(null);
      setExplanationQueueProgress(null);
      if (session.controller.signal.aborted) {
        setExplanationQueueMessage(
          session.kind === "prepare"
            ? `Explanation preparation canceled after ${session.completed} of ${session.total} requests`
            : "Explanation request canceled",
        );
      } else if (session.kind === "prepare") {
        setExplanationQueueMessage(
          session.failures > 0
            ? `${session.completed - session.failures} explanations prepared; ${session.failures} requests failed`
            : `${session.completed} explanations prepared`,
        );
      }
    });
  }

  function prepareExplanations() {
    if (computing || explanationQueueRef.current) return;
    const items = prepareExplanationQueue(
      holdings,
      scorecards,
      explanationModel,
      explanationPromptVersion,
    );
    if (items.length === 0) {
      setExplanationQueueMessage("No scored holdings need a current explanation");
      return;
    }
    startExplanationQueue(items, "prepare");
  }

  function explain(ticker: string) {
    const session = explanationQueueRef.current;
    if (session) {
      if (session.active.has(ticker)) return;
      const added = prioritizeManualExplanation(
        session.pending,
        session.active,
        ticker,
        currentTimeMs(),
      );
      if (added) {
        session.total += 1;
        session.tickers.add(ticker);
      }
      syncExplanationActivities(session);
      setExplanationQueueProgress({
        completed: session.completed,
        total: session.total,
      });
      return;
    }
    startExplanationQueue([{ ticker, queuedAt: currentTimeMs() }], "manual");
  }

  function cancelExplanationQueue() {
    const session = explanationQueueRef.current;
    if (!session) return;
    session.pending.length = 0;
    session.controller.abort();
  }

  const visibleHoldings = useMemo(() => {
    const filtered = filterHoldings(holdings, scorecards, {
      bucket: bucketFilter,
      durability: durabilityFilter,
      search,
    });
    return sortHoldings(filtered, scorecards, sortOrder);
  }, [holdings, scorecards, bucketFilter, durabilityFilter, search, sortOrder]);

  return (
    <>
      <p className="status-text">
        {progressSummary(progress)}{" "}
        <span className="muted">
          {progress.classifiedWeightPct.toFixed(0)}% of portfolio weight classified
        </span>
      </p>

      {message ? (
        <p className="alert alert-danger section-block" role="alert">
          {withoutTrailingPeriod(message)}
        </p>
      ) : null}

      <section aria-labelledby="needs-decision-title" className="section-block">
        <h2 className="section-heading" id="needs-decision-title">
          Needs your decision
        </h2>
        {queue.length === 0 ? (
          <p className="empty-state">Nothing is waiting for a decision</p>
        ) : (
          <ul className="holding-list">
            {queue.map((item) => (
              <li className="card" key={item.reviewId}>
                <div className="holding-header">
                  <div className="holding-identity">
                    <span className="holding-ticker">{item.ticker}</span>
                    <span className="holding-name">{item.investmentName}</span>
                    <BucketBadge bucket={item.currentBucket} />
                  </div>
                  <p className="holding-values">
                    <span>{formatUsd(item.valueUsdCents)}</span>
                    <span>{item.weightPct.toFixed(1)}% of portfolio</span>
                  </p>
                </div>
                <div className="alert section-block">
                  <p className="callout-message">{reviewReasonText(item.reason)}</p>
                  {item.reason === "data_gap" || item.reason === "foreign_filer" ? (
                    <p className="callout-detail">
                      Data gap or foreign filer{" "}
                      <HelpTip label="Data gap or foreign filer" topic="dataGap" />
                    </p>
                  ) : null}
                </div>

                {item.aiSuggestion ? (
                  <div className="ai-evidence">
                    <p className="callout-message">
                      AI-1 suggests: {bucketLabel(item.aiSuggestion)}
                      {item.confidence !== null && item.confidence !== undefined
                        ? ` · confidence ${item.confidence.toFixed(2)}`
                        : ""}
                    </p>
                    {item.evidence && item.evidence.length > 0 ? (
                      <ul className="callout-list small-text">
                        {item.evidence.map((entry, index) => (
                          <li key={`evidence-${index}`}>
                            {entry.claim}
                            <span className="small-text"> ({entry.source})</span>
                          </li>
                        ))}
                      </ul>
                    ) : null}
                    {item.counterEvidence && item.counterEvidence.length > 0 ? (
                      <div className="section-block">
                        <p className="small-text">Counter-evidence</p>
                        <ul className="callout-list small-text">
                          {item.counterEvidence.map((entry, index) => (
                            <li key={`counter-${index}`}>
                              {entry.claim}
                              <span className="small-text"> ({entry.source})</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    ) : null}
                  </div>
                ) : null}

                <input
                  aria-label={`Reason for ${item.ticker} bucket decision (optional)`}
                  className="form-control section-block"
                  onChange={(event) =>
                    setReasons((current) => ({ ...current, [item.ticker]: event.target.value }))
                  }
                  placeholder="Reason (optional)"
                  value={reasons[item.ticker] ?? ""}
                />

                <div
                  aria-label={`Choose a bucket for ${item.ticker}`}
                  className="segment-control"
                  role="group"
                >
                  {BUCKETS.map((bucket) => (
                    <button
                      aria-pressed={item.currentBucket === bucket.value}
                      className="segment-button"
                      disabled={busyTicker !== null}
                      key={bucket.value}
                      onClick={() => void label(item.ticker, bucket.value)}
                      type="button"
                    >
                      {bucket.label}
                    </button>
                  ))}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="all-holdings-title" className="section-block">
        <div className="section-heading-row">
          <h2 className="section-heading" id="all-holdings-title">
            All holdings
          </h2>
          <div className="scorecard-actions">
            <button
              className="button button-secondary"
              disabled={computing || explanationQueueProgress !== null || holdings.length === 0}
              onClick={prepareExplanations}
              type="button"
            >
              Prepare explanations
            </button>
            {explanationQueueProgress !== null ? (
              <button
                className="button button-secondary"
                onClick={cancelExplanationQueue}
                type="button"
              >
                {explanationQueueKind === "prepare"
                  ? "Cancel preparation"
                  : "Cancel explanation"}
              </button>
            ) : null}
            <button
              className="button button-primary"
              disabled={computing || explanationQueueProgress !== null || holdings.length === 0}
              onClick={() => void computeDurability()}
              type="button"
            >
              {computing ? "Computing durability…" : "Compute durability scorecards"}
            </button>
          </div>
        </div>
        <p className="small-text">
          Preparation queues only scored holdings with missing or outdated explanations
        </p>
        <div className="field-row holding-filters">
          <input
            aria-label="Search ticker or name"
            className="form-control"
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search ticker or name"
            value={search}
          />
          <select
            aria-label="Filter by bucket"
            className="form-control"
            onChange={(event) => setBucketFilter(event.target.value)}
            value={bucketFilter}
          >
            <option value="all">All buckets</option>
            {BUCKETS.map((bucket) => (
              <option key={bucket.value} value={bucket.value}>
                {bucket.label}
              </option>
            ))}
            <option value="unclassified">Unclassified</option>
          </select>
          <select
            aria-label="Filter by durability"
            className="form-control"
            onChange={(event) => setDurabilityFilter(parseDurabilityFilter(event.target.value))}
            value={durabilityFilter}
          >
            <option value="all">All durability</option>
            <option value="sturdy">Sturdy</option>
            <option value="mixed">Mixed</option>
            <option value="fragile">Fragile</option>
            <option value="not_scored">Not scored</option>
          </select>
          <select
            aria-label="Sort holdings"
            className="form-control"
            onChange={(event) => setSortOrder(parseSortOrder(event.target.value))}
            value={sortOrder}
          >
            <option value="largest">Largest holdings first</option>
            <option value="weakest">Weakest durability first</option>
          </select>
        </div>
        {computeProgress ? (
          <p className="status-text" role="status">
            Scoring {Math.min(computeProgress.completed + 1, computeProgress.total)} of{" "}
            {computeProgress.total} holdings… {elapsedSeconds}s elapsed
          </p>
        ) : null}
        {scorecardMessage ? (
          <p className="status-text" role="status">
            {withoutTrailingPeriod(scorecardMessage)}
          </p>
        ) : null}
        {explanationQueueProgress ? (
          <p className="status-text" role="status">
            {explanationQueueProgress.completed} of {explanationQueueProgress.total} explanation
            requests completed · {explanationQueueElapsed}s elapsed ·{" "}
            {explanationConcurrency} at a time
          </p>
        ) : null}
        {explanationQueueMessage ? (
          <p className="status-text" role="status">
            {withoutTrailingPeriod(explanationQueueMessage)}
          </p>
        ) : null}

        {visibleHoldings.length === 0 ? (
          <p className="empty-state">No holdings match this filter</p>
        ) : (
          <ul className="holding-list">
            {visibleHoldings.map((row) => (
              <li className="holding-card" key={row.ticker}>
                <div className="holding-identity">
                  <span className="holding-ticker">{row.ticker}</span>
                  <span className="holding-name">{row.investmentName}</span>
                  <BucketBadge bucket={row.bucket} />
                  <span className="holding-method">
                    <span>{methodLabel(row.method)}</span>
                    {row.method === "user_override" ? (
                      <HelpTip label="User override" topic="userOverride" />
                    ) : null}
                    {row.method === "deterministic_rule" ? (
                      <HelpTip label="Deterministic rule" topic="deterministicRule" />
                    ) : null}
                    <span className="method-id">({row.method})</span>
                    <span className="fundamentals-status"> · {row.fundamentalsStatus}</span>
                  </span>
                </div>
                <p className="holding-values">
                  <span>{formatUsd(row.valueUsdCents)}</span>
                  <span>{row.weightPct.toFixed(1)}%</span>
                </p>

                <DurabilityPanel
                  explanationError={explanationErrors[row.ticker] || null}
                  explanationActivity={explanationActivities[row.ticker]}
                  explanationModel={explanationModel}
                  explanationPromptVersion={explanationPromptVersion}
                  instrumentType={row.instrumentType}
                  now={explanationClock}
                  onExplain={() => void explain(row.ticker)}
                  scorecard={scorecards[row.ticker]}
                />

                <div
                  aria-label={`Change bucket for ${row.ticker}`}
                  className="segment-control"
                  role="group"
                >
                  {BUCKETS.map((bucket) => (
                    <button
                      aria-pressed={row.bucket === bucket.value}
                      className="segment-button"
                      disabled={busyTicker !== null || row.bucket === bucket.value}
                      key={bucket.value}
                      onClick={() => void label(row.ticker, bucket.value)}
                      type="button"
                    >
                      {bucket.label}
                    </button>
                  ))}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      {initialInspection && initialInspection.entries.length > 0 ? (
        <section aria-labelledby="ai1-inspection-title" className="section-block">
          <h2 className="section-heading" id="ai1-inspection-title">
            AI-1 inspection
          </h2>
          <p className="page-intro">
            From the most recent local eval ({initialInspection.generatedAt.slice(0, 10)}, model{" "}
            {initialInspection.model}). Your label is ground truth; a disagreement is inspection
            material, not an instruction to change it.
          </p>

          <div className="section-block">
            <select
              aria-label="Filter AI-1 inspection outcomes"
              className="form-control"
              onChange={(event) => setInspectionFilter(event.target.value)}
              value={inspectionFilter}
            >
              <option value="all">All outcomes</option>
              <option value="wrong_bucket">Wrong bucket</option>
              <option value="abstained">Abstained</option>
              <option value="rejected">Rejected output</option>
            </select>
          </div>

          <ul className="holding-list">
            {initialInspection.entries
              .filter(
                (entry) => inspectionFilter === "all" || entry.outcome === inspectionFilter,
              )
              .map((entry) => (
                <li className="card" key={`${entry.ticker}-${entry.outcome}`}>
                  <div className="section-heading-row">
                    <p className="holding-ticker">{entry.ticker}</p>
                    <p className="small-text">
                      {entry.outcome === "rejected"
                        ? "Rejected output"
                        : entry.outcome === "abstained"
                          ? "Abstained"
                          : "Wrong bucket"}
                    </p>
                  </div>
                  <p className="status-text">Your label: {bucketLabel(entry.paulLabel)}</p>
                  <p className="status-text">
                    AI-1: {entry.aiBucket ? bucketLabel(entry.aiBucket) : "none"}
                    {entry.confidence !== null ? ` · confidence ${entry.confidence.toFixed(2)}` : ""}
                  </p>
                  {entry.outcome === "rejected" ? (
                    <p className="alert section-block">
                      Rejected, not a classification. Offending numbers:{" "}
                      {entry.offendingTokens.join(", ") || "none"}
                    </p>
                  ) : null}
                  {entry.offendingTexts.length > 0 ? (
                    <ul className="callout-list small-text">
                      {entry.offendingTexts.map((text, index) => (
                        <li key={`offending-${index}`}>{text}</li>
                      ))}
                    </ul>
                  ) : null}
                  {entry.suppliedFacts.length > 0 ? (
                    <div className="section-block">
                      <p className="small-text">Supplied facts</p>
                      <ul className="callout-list small-text">
                        {entry.suppliedFacts.map((fact) => (
                          <li key={fact.factId}>
                            <span className="small-text">{fact.factId}: </span>
                            {fact.value === null ? "data gap" : fact.value} {fact.unit}
                          </li>
                        ))}
                      </ul>
                    </div>
                  ) : null}
                  {entry.reason ? (
                    <p className="small-text section-block">{entry.reason}</p>
                  ) : null}
                </li>
              ))}
          </ul>
        </section>
      ) : null}
    </>
  );
}
