"use client";

import { useState } from "react";
import { withoutTrailingPeriod } from "../ui-copy";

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
        setError(body?.error?.message ?? "The preview could not be created");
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
      setError("The preview request failed");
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
        setError(body?.error?.message ?? "The import could not be committed");
        return;
      }
      setResult(body as CommitResult);
    } catch {
      setError("The commit request failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="page-content">
      <h1 className="page-heading">Import positions</h1>
      <p className="page-intro">
        Choose a brokerage positions CSV, review the preview, confirm the as-of date and account
        labels,         then commit
      </p>

        <div className="card section-block">
          <input
            aria-label="Choose positions CSV file"
            accept=".csv,text/csv"
            className="form-control"
            onChange={(event) => setFile(event.target.files?.[0] ?? null)}
            type="file"
          />
          <button
            className="button button-primary section-block"
            disabled={!file || busy}
            onClick={handlePreview}
            type="button"
          >
            Preview
          </button>
        </div>

        {error ? (
          <p className="alert alert-danger section-block" role="alert">
            {withoutTrailingPeriod(error)}
          </p>
        ) : null}

        {preview ? (
          <div className="card section-block">
              <h2 className="section-heading">Import preview</h2>
              <p className="small-text">Preview ID: {preview.importId}</p>
              <p className="small-text">
                Provenance: {preview.provenance.source} / {preview.provenance.datasetId} v
                {preview.provenance.datasetVersion}
              </p>
              <p className="status-text numeric">
                {preview.positionCount} positions · {formatUsd(preview.totalValueUsdCents)} total
              </p>

              <label className="field-label section-block" htmlFor="as-of">
                As-of date
              </label>
              <input
                className="form-control"
                id="as-of"
                onChange={(event) => setAsOf(event.target.value)}
                type="date"
                value={asOf}
              />
              {preview.asOfGuess && !preview.asOf ? (
                <p className="alert small-text">
                  No as-of date in the file. The date above is a labeled guess from the file date;
                  confirm or change it.
                </p>
              ) : null}

              <h3 className="section-heading section-block">Accounts</h3>
              <ul className="holding-list">
                {preview.accounts.map((account) => (
                  <li className="card" key={account.accountRef}>
                    <p className="callout-message numeric">
                      Account {account.maskedAccountNumber} — {account.positionCount} positions,{" "}
                      {formatUsd(account.totalValueUsdCents)}
                    </p>
                    {account.topSymbols.length > 0 ? (
                      <p className="small-text section-block">
                        Top holdings: {account.topSymbols.join(", ")}
                      </p>
                    ) : null}
                    {account.needsMapping ? (
                      <div className="form-grid">
                        <input
                          aria-label={`Account ${account.maskedAccountNumber} label`}
                          className="form-control"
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
                          aria-label={`Account ${account.maskedAccountNumber} type`}
                          className="form-control"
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
                      <p className="status-text">
                        {account.label} ({account.accountType})
                      </p>
                    )}
                  </li>
                ))}
              </ul>

              <h3 className="section-heading section-block">Diff</h3>
              <p className="page-intro">
                New: {preview.diff.new.join(", ") || "none"} · Changed:{" "}
                {preview.diff.changed.join(", ") || "none"} · Closed:{" "}
                {preview.diff.closed.join(", ") || "none"} · Unchanged: {preview.diff.unchangedCount}
              </p>

              {preview.warnings.length > 0 ? (
                <>
                  <h3 className="section-heading section-block">Warnings</h3>
                  <ul className="callout-list">
                    {preview.warnings.map((warning, index) => (
                      <li className="callout callout-warning" key={`${warning.code}-${index}`}>
                        {warning.row ? `Row ${warning.row}: ` : ""}
                        {withoutTrailingPeriod(warning.message)}
                      </li>
                    ))}
                  </ul>
                </>
              ) : null}

              <button
                className="button button-primary section-block"
                disabled={busy || !asOf}
                onClick={handleCommit}
                type="button"
              >
                Commit import
              </button>
          </div>
        ) : null}

        {result ? (
          <div className="card alert-success section-block">
            <h2 className="section-heading">Import committed</h2>
            <p className="status-text numeric">
              {result.positionsStored} positions stored as of {result.asOf}
            </p>
            <p className="small-text">
              Import ID: {result.importId} · Audit ID: {result.auditId}
            </p>
          </div>
        ) : null}
    </section>
  );
}
