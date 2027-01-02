"use client";

import { useState } from "react";
import type { HoldingRow } from "@/domain/conformity/holdings";
import type { EvalInspection } from "@/domain/conformity/eval-inspection";
import { BucketBadge, bucketLabel } from "../bucket-badge";
import { HelpTip } from "../help-tip";
import { withoutTrailingPeriod } from "../ui-copy";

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
          <div className="field-row">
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
          </div>
        </div>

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
