"use client";

import { useEffect, useState } from "react";
import { withoutTrailingPeriod } from "./ui-copy";

interface RefreshOutcome {
  ticker: string;
  status: "fetched" | "cached" | "failed" | "data_gap";
  message: string;
}

interface RefreshResult {
  skipped: boolean;
  reason: string | null;
  fetched: number;
  cached: number;
  failed: number;
  dataGaps: number;
  outcomes: RefreshOutcome[];
}

/**
 * Refresh SEC fundamentals for holdings that need them. In demo mode the
 * button explains that the demo uses synthetic fundamentals and never calls
 * SEC, rather than pretending to fetch.
 *
 * A refresh can run for minutes. The endpoint returns one summary when it
 * finishes, so this shows an indeterminate indicator plus an elapsed count
 * rather than a per-holding counter: claiming "12 of 40" would need a
 * streaming response and a contract change, and an honest elapsed time is
 * enough to show the work is moving.
 */
export function RefreshFundamentalsButton({ demo }: { demo: boolean }) {
  const [busy, setBusy] = useState(false);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [result, setResult] = useState<RefreshResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!busy) return;
    const timer = setInterval(() => setElapsedSeconds((seconds) => seconds + 1), 1000);
    return () => clearInterval(timer);
  }, [busy]);

  async function refresh() {
    setBusy(true);
    setElapsedSeconds(0);
    setError(null);
    setResult(null);
    try {
      const response = await fetch("/api/v1/fundamentals/refresh", { method: "POST" });
      const body = await response.json();
      if (!response.ok) {
        setError(body?.error?.message ?? "Fundamentals could not be refreshed");
        return;
      }
      setResult(body as RefreshResult);
    } catch {
      setError("Fundamentals could not be refreshed");
    } finally {
      setBusy(false);
    }
  }

  if (demo) {
    return (
      <p className="status-text">
        Demo mode uses synthetic fundamentals and never calls SEC
      </p>
    );
  }

  return (
    <div>
      <button
        className="button button-secondary"
        disabled={busy}
        onClick={() => void refresh()}
        type="button"
      >
        {busy ? "Refreshing fundamentals…" : "Refresh fundamentals"}
      </button>
      {busy ? (
        <p className="status-text" role="status">
          Refreshing SEC fundamentals, {elapsedSeconds}s elapsed. This can take a
          few minutes; SEC requests are rate-limited.
        </p>
      ) : null}
      {error ? (
        <p className="status-text alert alert-danger">{withoutTrailingPeriod(error)}</p>
      ) : null}
      {result ? (
        <div className="status-text">
          {result.skipped ? (
            <p>{withoutTrailingPeriod(result.reason ?? "")}</p>
          ) : (
            <>
              <p>
                {result.fetched} fetched · {result.cached} already fresh ·{" "}
                {result.failed} failed · {result.dataGaps} data gaps
              </p>
              {result.outcomes.length > 0 ? (
                <details className="refresh-details">
                  <summary>Details</summary>
                  <ul className="callout-list small-text">
                    {result.outcomes.map((outcome) => (
                      <li key={outcome.ticker}>
                        {outcome.ticker}: {withoutTrailingPeriod(outcome.message)}
                      </li>
                    ))}
                  </ul>
                </details>
              ) : null}
            </>
          )}
        </div>
      ) : null}
    </div>
  );
}
