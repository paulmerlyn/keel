# Keel resume state (as of 2027-01-02)

## Where work stands
- Steps 1-8 implemented and committed. Step 9 is implemented in the working
  tree and awaits Paul's review; it remains uncommitted.
- Paul commits each step himself; never commit or push.
- Phase 1 is authorized step by step. Step 9 was authorized with
  `docs/implementation/step-09-scorecard-display.md`; later steps need Paul's
  approval and a prepared specification.

## What Step 7 delivered
- SEC fundamentals fetch + pruned, versioned cache (`src/domain/fundamentals/`).
- True trailing-twelve-month fact computation (period classification, unit
  filtering, restatement dedupe, annual+YTD arithmetic, Q4 derivation).
- SIC sector evidence: `fact_sector` + `fact_industry`, migration 007.
- AI-1 gateway with a number checker that rejects invented figures.
- Holdings page (`/review`) with all holdings + local-only eval inspection.
- Prompt v3: diversifiers are a role call, not a sector rule.
- Eval runner reports agreement overall and among valid outputs.

## What Step 8 delivered
- Deterministic five-test earnings-durability scorecards, with explicit
  inputs, periods, thresholds, data gaps, confidence factors, and provenance.
- Append-only `scorecards` table (migration 008), plus POST and GET API
  endpoints documented in OpenAPI 1.4.0.
- Registry-backed scorecard defaults, documented as proposals, including
  the assets-relative ROIC cutoff clarified by Paul.
- Cache pruning version 6 retains 44 periods and expanded US-GAAP/IFRS
  concepts, including debt, interest-expense, and EBITDA fallbacks; older SEC cache
  rows count as stale and are refetched.
- Synthetic computation/API coverage; no model calls in Step 8.

## What Step 9 delivered
- Holdings loads the latest scorecard per ticker with one database query, then
  computes only after explicit user action by sequentially calling the existing
  scorecard POST endpoint with progress and elapsed time.
- Scorecard details show five test states, reasons, inputs/units/periods,
  confidence as a completeness phrase, provenance dates, and plain-English
  data-gap explanations.
- Holdings can sort weakest durability first and combine durability, bucket,
  and text filters. Not-applicable holdings show a reason.
- AI-10 provides a deterministic summary and on-demand local-model explanation
  using only computed facts. Schema, cited IDs, recommendations, and numbers are
  validated; invalid output is retried once and then falls back to a stored
  template. Explanations are attached to immutable scorecard IDs.
- Added `GET /api/v1/scorecards` for latest results and
  `POST /api/v1/scorecards/{ticker}/explanation`; OpenAPI is 1.5.0 and ADR 0015
  records the contract decision.
- Dashboard refresh details are grouped by outcome, with foreign-filer partial
  evidence distinct from other gaps.
- The scorecard coverage follow-up adds same-period debt fallbacks, rejects
  TTM inputs ending more than twelve months before computation, and preserves
  those stale facts as explicit gaps. Scorecard computation version is now 4.
  The 44-period window is sufficient for five annual observations. Version 3
  lacked `LongTermDebt`, `DebtCurrent`,
  `LongTermDebtAndFinanceLeaseObligations`, and IFRS `Borrowings`; version 4
  lacked `InterestExpenseDebt`, `InterestAndDebtExpense`,
  `InterestExpenseNonoperating`, and `InterestExpenseNonOperating`; version 5
  lacked the EBITDA component fallbacks `DepreciationAndAmortization`,
  `Depreciation`, and `AmortizationOfIntangibleAssets`. A typical
  operating company with all five tests' required fresh inputs can score 5/5;
  this is not guaranteed when filings have gaps.
- AI-10 404 fallbacks retain Ollama's error body and configured model name;
  missing-model responses include the exact `ollama pull <model>` hint.
- AI-10 takes its requested fast model directly from `keel.config.yaml`;
  previously, an active SQLite profile could override that YAML value.
- Debt load uses leverage alone with a visible reason when interest concepts
  are genuinely absent; stale interest remains a data gap. Cash periods align
  by actual end date and duration with a seven-day matching tolerance.
- Step 9 follow-up 3 groups refresh tickers once and avoids repeating shared
  reasons. AI-10 disables thinking, caps output, uses configured keep-alive,
  distinguishes connection/timeout/model/HTTP/validation failures, and records
  queue wait, request latency, attempt number, model, prompt, and output length
  without duplicating portfolio values or explanation text in AI-call audit
  rows. Stale model/prompt explanations remain append-only; only a matching
  scorecard/model/prompt version is reused.
- Holdings has an explicit, cancelable "Prepare explanations" queue for scored
  holdings with missing or stale explanations. It prioritizes weakest
  durability, then larger values; a manual Explain click moves its holding to
  the front. Configured concurrency defaults to 1.
- Scorecard debt and ROIC now select the same latest complete balance-sheet
  date and shared debt resolver. A reported total is used directly; otherwise
  total debt is derived only when both current and noncurrent components are
  reported for the same date. A missing current portion is not treated as
  zero. EBITDA accepts aggregate D&A or a date-and-duration-matched reported
  depreciation/amortization pair; it never fills a missing component with zero.
  Complete component sums do not lower confidence; inferred missing components
  are not scored. Synthetic tests verify complete coverage at 5/5 and the
  debt-component gap case at 3/5.
- A mocked synthetic queue workload of 16 requests took 494/245/128 ms at
  concurrency 1/2/4, with 31/31/32 ms mean worker time and no failures.
  Observed process RSS deltas were +736/+32/+128 KiB, respectively;
  these delayed-worker measurements do not measure Ollama inference or justify
  raising the default concurrency.
- Step 9 follow-up 4 gives every holding an explanation state: idle, queued
  with position, generating with elapsed seconds, saved, template fallback/error,
  not scored, or not applicable. Manual requests are deduplicated and moved
  ahead of pending preparation work without interrupting the active request.
  Saved AI explanations can be regenerated; only a successfully validated
  result replaces the prior version. Failed regeneration preserves the saved
  explanation and displays the new error separately. No-scorecard, data-gap,
  and not-applicable holdings explain why AI text is unavailable.
- Final browser check used a production server explicitly configured with
  `KEEL_DATA_SOURCE=demo`; API health confirmed demo provenance. At 320px the
  page had no horizontal overflow. Keyboard-triggered requests showed the
  active holding's elapsed time and the next holding's queue position, while
  search remained enabled; mocked failures left prior explanations displayed.
- Inspected the Holdings page with an isolated `KEEL_DATA_SOURCE=demo` server.
  At 320px, the page remained 320px wide before and after scorecard computation
  and opening Details; HelpTips opened on keyboard focus and dismissed with
  Escape. The existing real-data dev server was not inspected or modified.

## Decisions settled (do not re-litigate)
- Fast model `gemma4:12b` (Jan 1, 2027 eval: 34/47 agreed, 0 rejected, vs
  qwen3.5:9b 28/47, 2 rejected). Primary stays `gemma4:31b`.
- Diversifiers = role call, not sector rule. Sector is evidence only.
- `classification.fitsPreferenceMaxPe` 25; `autoAcceptConfidence` 0.65.
- Action queue starts `sized_with_funding` (A2 revised).
- Watchlist uses bucket-specific lanes (A3 revised).
- Single-name cap 5%; cash/gold/ETF/mutual funds exempt.
- ROIC is not applicable at or below the configured percentage of total
  assets (1% proposal); if assets are unavailable, the cutoff is zero.

## Deferred items (do NOT build until asked)
- Drift attribution is all-price only; four-way decomposition deferred until
  position history exists.
- Demo fixture rebalance deferred.
- `distanceToBandUsdCents` is unsigned; OpenAPI says signed cents.
- Bucket-band violations carry an empty `positions` list.
- `account_concentration` rule weight exists but no rule configured.
- IFRS concept names in `prune.ts` unvalidated against a real 20-F payload.
- Refresh progress is indeterminate (elapsed time), not per-holding; a real
  counter needs a streaming response + ADR.
- `scorecard.maxPeHistoryPercentile` remains unused until Paul approves a
  historical price source; Step 8 reports `price_history_unavailable`.
- Historical price sourcing, tuning scorecard thresholds, filing-text
  extraction, and all work beyond Step 9 remain deferred pending a prepared
  specification and Paul's approval.

## Conventions that matter
- Money is integer cents; percentages are percentage points (33.5 = 33.5%).
- Migrations are append-only; never edit an applied migration (checksum guard).
- Tests share `data/keel-demo.db`; `PRAGMA busy_timeout = 5000` avoids races.
- Deleting/recreating files while `next dev` runs leaves stale Turbopack
  entries — fix with `rm -rf .next`.
- Dummy data only in code, tests, fixtures, docs, commits.
- `eval-local/` and `eval-runs/` are gitignored; real eval details stay local.

## Verification commands
`npm test`, `npm run lint`, `npm run typecheck`, `npm run build`,
`npm run eval:dry-run`, `npm run guardrails:check`, `npm run guardrails:runtime`,
`npm run guardrails:scan -- .next`, `npm run guardrails:precommit`,
`git diff --check`.

## Caveats
- Any browser/UI check by an implementation model runs in demo configuration only. Verify KEEL_DATA_SOURCE=demo before starting a server for inspection; never render the real-data app into model-visible output.

## Prior chat history (if you need the reasoning, not just the state)
- Current session transcript (Dec 31 - Jan 1, ~4.9 MB):
  `~/Library/Application Support/Code/User/workspaceStorage/eb0f69f4b8f4b6afa72c62028cd9fbdf/GitHub.copilot-chat/transcripts/b85a2c14-deb5-4567-b592-addd62a45fc7.jsonl`
- Earlier session (Dec 30, ~1.3 MB):
  `.../transcripts/b0af891f-72e4-4203-9c12-3a52941af9f4.jsonl`
- Record shape: `{"type":"user.message","data":{"content":"..."}}` for user
  text; assistant text in `assistant.message` -> `data.content`. Other types:
  `assistant.turn_start`, `assistant.turn_end`, `tool.execution_start`,
  `tool.execution_complete`, `session.start`.
- `session_store_sql` only indexes the current session, not older ones.
- The repo itself is the better source: `docs/implementation/step-07-*.md`,
  `docs/adr/0012-*`, `docs/adr/0013-*`, `docs/evaluation.md` section 11.
