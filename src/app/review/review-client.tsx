"use client";

import { useState } from "react";

export interface QueueItem {
  reviewId: string;
  ticker: string;
  investmentName: string;
  instrumentType: string;
  currentBucket: string;
  reason: string;
  valueUsdCents: number;
  weightPct: number;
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
}: {
  initialQueue: QueueItem[];
  initialProgress: ReviewProgress;
}) {
  const [queue, setQueue] = useState<QueueItem[]>(initialQueue);
  const [progress, setProgress] = useState<ReviewProgress>(initialProgress);
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [message, setMessage] = useState<string | null>(null);
  const [busyTicker, setBusyTicker] = useState<string | null>(null);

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
      // The saved card leaves the list immediately.
      setQueue((current) => current.filter((item) => item.ticker !== ticker));
      await refresh();
    } finally {
      setBusyTicker(null);
    }
  }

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

      {queue.length === 0 ? (
        <p className="mt-8 text-sm text-[#52615b]">Nothing is waiting for a decision.</p>
      ) : (
        <ul className="mt-6 space-y-4">
          {queue.map((item) => (
            <li className="rounded-2xl border border-emerald-900/10 bg-white p-5" key={item.reviewId}>
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <p className="text-lg font-semibold text-[#17231f]">{item.ticker}</p>
                <p className="text-sm text-[#52615b]">
                  {formatUsd(item.valueUsdCents)} · {item.weightPct.toFixed(1)}% of portfolio
                </p>
              </div>
              <p className="mt-1 text-sm text-[#52615b]">{item.investmentName}</p>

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
    </>
  );
}
