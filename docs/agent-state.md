# Keel resume state (as of 2027-01-02)

## Where work stands
- Steps 1-7 implemented and committed. Step 8 is implemented in the working
  tree and awaits Paul's review; it remains uncommitted.
- Paul commits each step himself; never commit or push.
- Phase 1 is authorized step by step. Step 9 and work beyond it need Paul's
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
- Cache pruning version 3 retains 44 periods and expanded US-GAAP/IFRS
  concepts; older SEC cache rows count as stale and are refetched.
- Synthetic computation/API coverage; no model calls in Step 8.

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
- Scorecard display and AI explanation are Step 9 work; Step 8 adds no UI or
  model calls.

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
