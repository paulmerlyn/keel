"use client";

import { useState } from "react";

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
 */
export function RefreshFundamentalsButton({ demo }: { demo: boolean }) {
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<RefreshResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function refresh() {
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      const response = await fetch("/api/v1/fundamentals/refresh", { method: "POST" });
      const body = await response.json();
      if (!response.ok) {
        setError(body?.error?.message ?? "Fundamentals could not be refreshed.");
        return;
      }
      setResult(body as RefreshResult);
    } catch {
      setError("Fundamentals could not be refreshed.");
    } finally {
      setBusy(false);
    }
  }

  if (demo) {
    return (
      <p className="mt-3 text-sm text-[#52615b]">
        Demo mode uses synthetic fundamentals and never calls SEC.
      </p>
    );
  }

  return (
    <div className="mt-3">
      <button
        className="rounded-lg border border-emerald-900/20 px-4 py-2 text-sm font-semibold text-[#17231f] hover:bg-emerald-50 disabled:opacity-50"
        disabled={busy}
        onClick={() => void refresh()}
        type="button"
      >
        {busy ? "Refreshing fundamentals…" : "Refresh fundamentals"}
      </button>
      {error ? <p className="mt-2 text-sm text-red-900">{error}</p> : null}
      {result ? (
        <div className="mt-2 text-sm text-[#52615b]">
          {result.skipped ? (
            <p>{result.reason}</p>
          ) : (
            <>
              <p>
                {result.fetched} fetched · {result.cached} already fresh ·{" "}
                {result.failed} failed · {result.dataGaps} data gaps
              </p>
              {result.outcomes.length > 0 ? (
                <ul className="mt-1 space-y-1 text-xs text-[#65716c]">
                  {result.outcomes.map((outcome) => (
                    <li key={outcome.ticker}>
                      {outcome.ticker}: {outcome.message}
                    </li>
                  ))}
                </ul>
              ) : null}
            </>
          )}
        </div>
      ) : null}
    </div>
  );
}
