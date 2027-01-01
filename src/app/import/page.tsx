"use client";

import { useState } from "react";

interface PreviewAccount {
  accountRef: string;
  label: string | null;
  accountType: string | null;
  needsMapping: boolean;
  maskedAccountNumber: string;
  positionCount: number;
  totalValueUsdCents: number;
  topSymbols: string[];
}

interface PreviewWarning {
  row: number | null;
  code: string;
  message: string;
}

interface Preview {
  importId: string;
  status: string;
  asOf: string | null;
  asOfGuess: string | null;
  provenance: { source: string; datasetId: string; datasetVersion: string };
  accounts: PreviewAccount[];
  diff: { new: string[]; changed: string[]; closed: string[]; unchangedCount: number };
  warnings: PreviewWarning[];
  positionCount: number;
  totalValueUsdCents: number;
  createdAt: string;
}

const ACCOUNT_TYPES = [
  { value: "rollover_ira", label: "Rollover IRA" },
  { value: "sep_ira", label: "SEP IRA" },
  { value: "roth_ira", label: "Roth IRA" },
  { value: "traditional_ira", label: "Traditional IRA" },
  { value: "taxable", label: "Taxable" },
  { value: "other", label: "Other" },
];

function formatUsd(cents: number): string {
  return (cents / 100).toLocaleString("en-US", {
    style: "currency",
    currency: "USD",
  });
}

interface CommitResult {
  importId: string;
  status: string;
  positionsStored: number;
  asOf: string;
  auditId: string;
}

export default function ImportPage() {
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [asOf, setAsOf] = useState("");
  const [labels, setLabels] = useState<Record<string, { label: string; accountType: string }>>({});
  const [result, setResult] = useState<CommitResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function handlePreview() {
    if (!file) return;
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      const form = new FormData();
      form.append("file", file);
      const response = await fetch("/api/v1/imports", { method: "POST", body: form });
      const body = await response.json();
      if (!response.ok) {
        setError(body?.error?.message ?? "The preview could not be created.");
        setPreview(null);
        return;
      }
      setPreview(body as Preview);
      setAsOf(body.asOf ?? body.asOfGuess ?? "");
      const initial: Record<string, { label: string; accountType: string }> = {};
      for (const account of body.accounts as PreviewAccount[]) {
        initial[account.accountRef] = {
          label: account.label ?? "",
          accountType: account.accountType ?? "",
        };
      }
      setLabels(initial);
    } catch {
      setError("The preview request failed.");
    } finally {
      setBusy(false);
    }
  }

  async function handleCommit() {
    if (!preview) return;
    setBusy(true);
    setError(null);
    try {
      const accountMappings = preview.accounts
        .filter((account) => account.needsMapping)
        .map((account) => ({
          accountRef: account.accountRef,
          label: labels[account.accountRef]?.label ?? "",
          accountType: labels[account.accountRef]?.accountType ?? "",
        }));
      const response = await fetch(`/api/v1/imports/${preview.importId}/commit`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ confirm: true, asOf, accountMappings }),
      });
      const body = await response.json();
      if (!response.ok) {
        setError(body?.error?.message ?? "The import could not be committed.");
        return;
      }
      setResult(body as CommitResult);
    } catch {
      setError("The commit request failed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="min-h-screen bg-[#f6f7f4] px-6 py-12">
      <section className="mx-auto max-w-3xl">
        <h1 className="text-3xl font-semibold tracking-tight text-[#17231f]">Import positions</h1>
        <p className="mt-3 text-[#52615b]">
          Choose a brokerage positions CSV, review the preview, confirm the as-of date and account
          labels, then commit.
        </p>

        <div className="mt-8 rounded-2xl border border-emerald-900/10 bg-white p-6">
          <input
            accept=".csv,text/csv"
            className="block w-full text-sm"
            onChange={(event) => setFile(event.target.files?.[0] ?? null)}
            type="file"
          />
          <button
            className="mt-4 rounded-lg bg-emerald-800 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
            disabled={!file || busy}
            onClick={handlePreview}
            type="button"
          >
            Preview
          </button>
        </div>

        {error ? (
          <p className="mt-6 rounded-lg border border-red-300 bg-red-50 p-4 text-sm text-red-900" role="alert">
            {error}
          </p>
        ) : null}

        {preview ? (
          <div className="mt-8 space-y-6">
            <div className="rounded-2xl border border-emerald-900/10 bg-white p-6">
              <h2 className="text-lg font-semibold text-[#17231f]">Import preview</h2>
              <p className="mt-1 text-xs text-[#65716c]">Preview ID: {preview.importId}</p>
              <p className="mt-1 text-sm text-[#52615b]">
                Provenance: {preview.provenance.source} / {preview.provenance.datasetId} v
                {preview.provenance.datasetVersion}
              </p>
              <p className="mt-2 text-sm text-[#17231f]">
                {preview.positionCount} positions · {formatUsd(preview.totalValueUsdCents)} total
              </p>

              <label className="mt-4 block text-sm font-medium text-[#17231f]" htmlFor="as-of">
                As-of date
              </label>
              <input
                className="mt-1 rounded-lg border border-emerald-900/20 px-3 py-2 text-sm"
                id="as-of"
                onChange={(event) => setAsOf(event.target.value)}
                type="date"
                value={asOf}
              />
              {preview.asOfGuess && !preview.asOf ? (
                <p className="mt-1 text-xs text-amber-800">
                  No as-of date in the file. The date above is a labeled guess from the file date;
                  confirm or change it.
                </p>
              ) : null}

              <h3 className="mt-6 text-sm font-semibold text-[#17231f]">Accounts</h3>
              <ul className="mt-2 space-y-3">
                {preview.accounts.map((account) => (
                  <li className="rounded-lg border border-emerald-900/10 p-3" key={account.accountRef}>
                    <p className="text-sm font-medium text-[#17231f]">
                      Account {account.maskedAccountNumber} — {account.positionCount} positions,{" "}
                      {formatUsd(account.totalValueUsdCents)}
                    </p>
                    {account.topSymbols.length > 0 ? (
                      <p className="mt-1 text-xs text-[#65716c]">
                        Top holdings: {account.topSymbols.join(", ")}
                      </p>
                    ) : null}
                    {account.needsMapping ? (
                      <div className="mt-2 flex gap-2">
                        <input
                          className="rounded-lg border border-emerald-900/20 px-2 py-1 text-sm"
                          onChange={(event) =>
                            setLabels((current) => ({
                              ...current,
                              [account.accountRef]: {
                                label: event.target.value,
                                accountType: current[account.accountRef]?.accountType ?? "",
                              },
                            }))
                          }
                          placeholder="Label"
                          value={labels[account.accountRef]?.label ?? ""}
                        />
                        <select
                          className="rounded-lg border border-emerald-900/20 px-2 py-1 text-sm"
                          onChange={(event) =>
                            setLabels((current) => ({
                              ...current,
                              [account.accountRef]: {
                                label: current[account.accountRef]?.label ?? "",
                                accountType: event.target.value,
                              },
                            }))
                          }
                          value={labels[account.accountRef]?.accountType ?? ""}
                        >
                          <option value="">Choose type…</option>
                          {ACCOUNT_TYPES.map((type) => (
                            <option key={type.value} value={type.value}>
                              {type.label}
                            </option>
                          ))}
                        </select>
                      </div>
                    ) : (
                      <p className="mt-1 text-sm text-[#17231f]">
                        {account.label} ({account.accountType})
                      </p>
                    )}
                  </li>
                ))}
              </ul>

              <h3 className="mt-6 text-sm font-semibold text-[#17231f]">Diff</h3>
              <p className="mt-1 text-sm text-[#52615b]">
                New: {preview.diff.new.join(", ") || "none"} · Changed:{" "}
                {preview.diff.changed.join(", ") || "none"} · Closed:{" "}
                {preview.diff.closed.join(", ") || "none"} · Unchanged: {preview.diff.unchangedCount}
              </p>

              {preview.warnings.length > 0 ? (
                <>
                  <h3 className="mt-6 text-sm font-semibold text-[#17231f]">Warnings</h3>
                  <ul className="mt-2 space-y-1 text-sm text-amber-900">
                    {preview.warnings.map((warning, index) => (
                      <li key={`${warning.code}-${index}`}>
                        {warning.row ? `Row ${warning.row}: ` : ""}
                        {warning.message}
                      </li>
                    ))}
                  </ul>
                </>
              ) : null}

              <button
                className="mt-6 rounded-lg bg-emerald-800 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
                disabled={busy || !asOf}
                onClick={handleCommit}
                type="button"
              >
                Commit import
              </button>
            </div>
          </div>
        ) : null}

        {result ? (
          <div className="mt-8 rounded-2xl border border-emerald-300 bg-emerald-50 p-6">
            <h2 className="text-lg font-semibold text-[#17231f]">Import committed</h2>
            <p className="mt-2 text-sm text-[#52615b]">
              {result.positionsStored} positions stored as of {result.asOf}.
            </p>
            <p className="mt-1 text-xs text-[#65716c]">
              Import ID: {result.importId} · Audit ID: {result.auditId}
            </p>
          </div>
        ) : null}
      </section>
    </main>
  );
}
