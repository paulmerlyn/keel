# Step 5: Vanguard CSV import with preview (Phase 1)

Status: authorized December 30, 2026, after Step 4 review and tidy-up.
This is the first step that can touch a real export, locally only.
Conformity scoring and dashboard are Step 6.

## Ground truth: the inspected export structure

From `docs/data-dictionary.md` section 2.6 (structure inspected
December 29, 2026; no real rows in the repo):

- One CSV file contains two tables. Positions first, header:
  `Account Number, Investment Name, Symbol, Shares, Share Price,
  Total Value` plus a trailing empty field.
- Blank separator lines, then a transaction-history table with its own
  header. Phase 1 imports positions only: stop at the transaction
  header, report that transaction history was present and ignored,
  never parse transaction rows as positions.
- Account groups separated by blank lines; header not repeated; account
  number repeated on every row. Same symbol may appear in more than one
  account: one position row per account.
- Shares may be fractional (up to 3 decimals seen). Share prices may
  carry sub-cent precision (up to 4 decimals): store integer
  microdollars. `Total Value` is authoritative: store integer cents.
- Money fields are plain decimals in the sample; tolerate dollar signs,
  thousands commas, parentheses, UTF-8 BOM, and CRLF. Warn, never guess,
  when a value is unparseable.
- A zero-share, zero-value row can appear: surface as a preview warning
  and exclude from weights/classification; never drop silently.
- Cash/money-market holdings are ordinary rows with symbols.
- The positions table has no as-of date, account label/type, cost basis,
  or currency. Ask Paul to confirm the as-of date (file date offered
  only as a labeled guess) and, on first import, map each account number
  to a local label and type. Cost basis stays null; never invent it.
- Account numbers are local-only: store only the salted
  `source_ref_hash`; raw numbers never stored, logged, or returned by
  the API.

## Scope

1. **Parser** (`src/domain/import/` or `src/import/`): pure function
   from CSV text to a preview object — accounts, positions, warnings,
   ignored-transaction notice, row counts, totals. No database writes.
2. **Preview then commit**: preview is computed and shown first;
   nothing is written until Paul confirms as-of date and account
   mapping. Commit writes one `imports` row plus `positions`,
   `accounts`, and `instruments` rows in a single transaction, with
   dataset provenance `real` (or `demo` for the synthetic fixture path).
   Re-importing the same file is idempotent via file hash: report
   "already imported" instead of duplicating.
3. **API**: implement the OpenAPI import endpoints exactly as
   specified in `docs/api/openapi.yaml` version 1.1.0 (see ADR 0007:
   preview/commit carry as-of confirmation and opaque accountRef
   mappings; snapshotId is nullable until Step 6). Do not change the
   contract further; if the shape cannot express something, stop and
   report.
4. **Minimal UI**: an import page — choose file, see preview table with
   warnings, confirm as-of date and account labels, commit, see result.
   Plain and functional; dashboard polish is Step 6. Demo mode imports
   only the synthetic fixture file and keeps the demo banner.
5. **Guardrails**: import is refused in non-local deployment; real
   import requires `KEEL_DATA_SOURCE=real` and local deployment;
   uploaded file contents are never logged; raw account numbers never
   leave the parser except as salted hashes.
6. **Tests**: synthetic CSV files with the inspected two-table shape —
   multiple accounts, repeated symbol across accounts, fractional
   shares, sub-cent price, zero-share row, money-market row, blank
   separators, transaction section ignored, BOM/CRLF, unparseable value
   warning, idempotent re-import, non-local refusal. Synthetic data
   only; no real tickers, balances, or account numbers in tests or
   fixtures.

## Out of scope

- Conformity scoring, bucket classification, AI calls, dashboard.
- Transaction-history import, cost-basis reconstruction.
- Any hosted upload, brokerage credentials, or trade path.
- Committing or pushing before Muse reviews.

## Done when

- Lint, typecheck, test, build, eval:dry-run, guardrails checks, and
  `git diff --check` pass; report observed results.
- A synthetic two-table file previews and commits end to end in demo
  mode; re-import is reported as already imported.
- README/runbook updated only where commands or flows become real.
- Handoff in AGENTS.md format. Paul and Muse review before Step 6,
  and before Paul imports his real export.
