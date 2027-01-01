"use client";

import { useState } from "react";
import type { HoldingRow } from "@/domain/conformity/holdings";
import type { EvalInspection } from "@/domain/conformity/eval-inspection";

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
      return "Review forced: a fundamentals fact is missing, so AI-1 could not decide.";
    case "stale_data":
      return "Review forced: the fundamentals or share price are older than their freshness budget.";
    case "pe_near_ceiling":
      return "Review forced: the trailing P/E is close to the configured ceiling.";
    case "negative_earnings":
      return "Review forced: earnings are negative, so a valuation multiple is not meaningful.";
    case "foreign_filer":
      return "Review forced: this is a foreign filer, so the filing evidence is partial.";
    case "low_confidence":
      return "Review forced: AI-1 confidence is below the auto-accept threshold.";
    case "invalid_ai_output":
      return "Review forced: AI-1 output was rejected and could not be used.";
    case "ai_unavailable":
      return "Review forced: the local model was unavailable.";
    case "model_requested_review":
      return "Review forced: AI-1 asked for a human decision.";
    default:
      return "Review forced: no deterministic rule applies to this holding.";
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

/**
 * Plain-English progress. When nothing is waiting it says so, rather than
 * reporting a manual-label count that reads like unfinished work.
 */
function progressSummary(progress: ReviewProgress): string {
  if (progress.total === 0) return "No holdings are stored yet.";
  const parts = [
    `${progress.manualLabels} by you`,
    `${progress.deterministic} by rule`,
    ...(progress.registryHints > 0 ? [`${progress.registryHints} by registry hint`] : []),
  ].join(", ");
  if (progress.unclassified === 0) {
    return `All ${progress.total} holdings are classified: ${parts}.`;
  }
  return `${progress.unclassified} of ${progress.total} holdings still need a bucket. ${parts}.`;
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

export function ReviewClient({
  initialQueue,
  initialProgress,
  initialHoldings,
  initialInspection,
}: {
  initialQueue: QueueItem[];
  initialProgress: ReviewProgress;
  initialHoldings: HoldingRow[];
  initialInspection: EvalInspection | null;
}) {
  const [queue, setQueue] = useState<QueueItem[]>(initialQueue);
  const [progress, setProgress] = useState<ReviewProgress>(initialProgress);
  const [holdings, setHoldings] = useState<HoldingRow[]>(initialHoldings);
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [message, setMessage] = useState<string | null>(null);
  const [busyTicker, setBusyTicker] = useState<string | null>(null);
  const [bucketFilter, setBucketFilter] = useState<string>("all");
  const [search, setSearch] = useState("");
  const [inspectionFilter, setInspectionFilter] = useState<string>("all");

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
        setMessage(body?.error?.message ?? "The override could not be saved.");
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

  const visibleHoldings = holdings.filter((row) => {
    if (bucketFilter !== "all" && row.bucket !== bucketFilter) return false;
    if (search.trim() === "") return true;
    const needle = search.trim().toLowerCase();
    return (
      row.ticker.toLowerCase().includes(needle) ||
      row.investmentName.toLowerCase().includes(needle)
    );
  });

  return (
    <>
      <p className="mt-6 text-sm font-medium text-[#17231f]">
        {progressSummary(progress)}{" "}
        <span className="font-normal text-[#52615b]">
          {progress.classifiedWeightPct.toFixed(0)}% of portfolio weight classified.
        </span>
      </p>

      {message ? (
        <p className="mt-4 rounded-lg border border-red-300 bg-red-50 p-4 text-sm text-red-900" role="alert">
          {message}
        </p>
      ) : null}

      <h2 className="mt-10 text-xl font-semibold text-[#17231f]">Needs your decision</h2>
      {queue.length === 0 ? (
        <p className="mt-3 text-sm text-[#52615b]">Nothing is waiting for a decision.</p>
      ) : (
        <ul className="mt-4 space-y-4">
          {queue.map((item) => (
            <li className="rounded-2xl border border-emerald-900/10 bg-white p-5" key={item.reviewId}>
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <p className="text-lg font-semibold text-[#17231f]">{item.ticker}</p>
                <p className="text-sm text-[#52615b]">
                  {formatUsd(item.valueUsdCents)} · {item.weightPct.toFixed(1)}% of portfolio
                </p>
              </div>
              <p className="mt-1 text-sm text-[#52615b]">{item.investmentName}</p>

              <p className="mt-2 text-sm text-amber-900">{reviewReasonText(item.reason)}</p>

              {item.aiSuggestion ? (
                <div className="mt-3 rounded-lg border border-emerald-900/10 bg-emerald-50/50 p-3">
                  <p className="text-sm font-medium text-[#17231f]">
                    AI-1 suggests: {item.aiSuggestion.replace(/_/g, " ")}
                    {item.confidence !== null && item.confidence !== undefined
                      ? ` · confidence ${item.confidence.toFixed(2)}`
                      : ""}
                  </p>
                  {item.evidence && item.evidence.length > 0 ? (
                    <ul className="mt-2 space-y-1 text-xs text-[#52615b]">
                      {item.evidence.map((entry, index) => (
                        <li key={`evidence-${index}`}>
                          {entry.claim}
                          <span className="text-[#65716c]"> ({entry.source})</span>
                        </li>
                      ))}
                    </ul>
                  ) : null}
                  {item.counterEvidence && item.counterEvidence.length > 0 ? (
                    <div className="mt-2">
                      <p className="text-xs font-medium text-[#52615b]">Counter-evidence</p>
                      <ul className="mt-1 space-y-1 text-xs text-[#52615b]">
                        {item.counterEvidence.map((entry, index) => (
                          <li key={`counter-${index}`}>
                            {entry.claim}
                            <span className="text-[#65716c]"> ({entry.source})</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ) : null}
                </div>
              ) : null}

              <input
                className="mt-3 w-full rounded-lg border border-emerald-900/20 px-2 py-1 text-sm"
                onChange={(event) =>
                  setReasons((current) => ({ ...current, [item.ticker]: event.target.value }))
                }
                placeholder="Reason (optional)"
                value={reasons[item.ticker] ?? ""}
              />

              <div className="mt-3 flex flex-wrap gap-2">
                {BUCKETS.map((bucket) => (
                  <button
                    className="rounded-lg border border-emerald-900/20 px-3 py-1 text-sm font-medium text-[#17231f] hover:bg-emerald-50 disabled:opacity-50"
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

      <h2 className="mt-12 text-xl font-semibold text-[#17231f]">All holdings</h2>

      <div className="mt-4 flex flex-wrap gap-3">
        <input
          className="rounded-lg border border-emerald-900/20 px-3 py-1 text-sm"
          onChange={(event) => setSearch(event.target.value)}
          placeholder="Search ticker or name"
          value={search}
        />
        <select
          className="rounded-lg border border-emerald-900/20 px-3 py-1 text-sm"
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
      </div>

      {visibleHoldings.length === 0 ? (
        <p className="mt-4 text-sm text-[#52615b]">No holdings match this filter.</p>
      ) : (
        <ul className="mt-4 space-y-3">
          {visibleHoldings.map((row) => (
            <li className="rounded-2xl border border-emerald-900/10 bg-white p-4" key={row.ticker}>
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <p className="text-base font-semibold text-[#17231f]">{row.ticker}</p>
                <p className="text-sm text-[#52615b]">
                  {formatUsd(row.valueUsdCents)} · {row.weightPct.toFixed(1)}% of portfolio
                </p>
              </div>
              <p className="mt-1 text-sm text-[#52615b]">{row.investmentName}</p>
              <p className="mt-2 text-sm text-[#17231f]">
                {row.bucket.replace(/_/g, " ")} · {row.method.replace(/_/g, " ")}
              </p>
              <p className="mt-1 text-xs text-[#65716c]">{row.fundamentalsStatus}</p>

              <div className="mt-3 flex flex-wrap gap-2">
                {BUCKETS.map((bucket) => (
                  <button
                    className="rounded-lg border border-emerald-900/20 px-2 py-1 text-xs font-medium text-[#17231f] hover:bg-emerald-50 disabled:opacity-50"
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

      {initialInspection && initialInspection.entries.length > 0 ? (
        <>
          <h2 className="mt-12 text-xl font-semibold text-[#17231f]">AI-1 inspection</h2>
          <p className="mt-2 text-sm text-[#52615b]">
            From the most recent local eval ({initialInspection.generatedAt.slice(0, 10)}, model{" "}
            {initialInspection.model}). Your label is ground truth; a disagreement is inspection
            material, not an instruction to change it.
          </p>

          <div className="mt-4">
            <select
              className="rounded-lg border border-emerald-900/20 px-3 py-1 text-sm"
              onChange={(event) => setInspectionFilter(event.target.value)}
              value={inspectionFilter}
            >
              <option value="all">All outcomes</option>
              <option value="wrong_bucket">Wrong bucket</option>
              <option value="abstained">Abstained</option>
              <option value="rejected">Rejected output</option>
            </select>
          </div>

          <ul className="mt-4 space-y-3">
            {initialInspection.entries
              .filter(
                (entry) => inspectionFilter === "all" || entry.outcome === inspectionFilter,
              )
              .map((entry) => (
                <li
                  className="rounded-2xl border border-emerald-900/10 bg-white p-4"
                  key={`${entry.ticker}-${entry.outcome}`}
                >
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <p className="text-base font-semibold text-[#17231f]">{entry.ticker}</p>
                    <p className="text-xs font-medium uppercase tracking-wide text-[#65716c]">
                      {entry.outcome === "rejected"
                        ? "Rejected output"
                        : entry.outcome === "abstained"
                          ? "Abstained"
                          : "Wrong bucket"}
                    </p>
                  </div>
                  <p className="mt-2 text-sm text-[#17231f]">
                    Your label: {entry.paulLabel.replace(/_/g, " ")}
                  </p>
                  <p className="mt-1 text-sm text-[#52615b]">
                    AI-1: {entry.aiBucket ? entry.aiBucket.replace(/_/g, " ") : "none"}
                    {entry.confidence !== null ? ` · confidence ${entry.confidence.toFixed(2)}` : ""}
                  </p>
                  {entry.outcome === "rejected" ? (
                    <p className="mt-2 text-sm text-amber-900">
                      Rejected, not a classification. Offending numbers:{" "}
                      {entry.offendingTokens.join(", ") || "none"}
                    </p>
                  ) : null}
                  {entry.offendingTexts.length > 0 ? (
                    <ul className="mt-2 space-y-1 text-xs text-[#52615b]">
                      {entry.offendingTexts.map((text, index) => (
                        <li key={`offending-${index}`}>{text}</li>
                      ))}
                    </ul>
                  ) : null}
                  {entry.suppliedFacts.length > 0 ? (
                    <div className="mt-2">
                      <p className="text-xs font-medium text-[#52615b]">Supplied facts</p>
                      <ul className="mt-1 space-y-1 text-xs text-[#65716c]">
                        {entry.suppliedFacts.map((fact) => (
                          <li key={fact.factId}>
                            {fact.factId}: {fact.value === null ? "data gap" : fact.value}{" "}
                            {fact.unit}
                          </li>
                        ))}
                      </ul>
                    </div>
                  ) : null}
                  {entry.reason ? (
                    <p className="mt-2 text-xs text-[#65716c]">{entry.reason}</p>
                  ) : null}
                </li>
              ))}
          </ul>
        </>
      ) : null}
    </>
  );
}
