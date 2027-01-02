# Step 9 — Scorecard on the Holdings page, with explanation (Phase 2)

Status: prepared January 1, 2027, after Step 8 was implemented,
reviewed, and committed by Paul. Fundamentals were refreshed under
pruning version 3 (40 fetched, 0 failed, 9 data gaps).

## Why, in plain English

Step 8 taught Keel to grade each company: debt load, cash generation,
return on capital, earnings stability, and valuation, combined into
one durability score. But the grades live behind an API endpoint —
Paul cannot see them. Step 9 puts them on the Holdings page, where he
already reviews each holding, with a short plain-English explanation
of what the grade means.

Example of the finished card (fictional company):

> **ACME — Durability 78 (sturdy)**
> Debt is light and profit turns into cash reliably; the weak spot is
> earnings, which swung down twice in five years.
> Debt 92 · Cash 85 · Return on capital 74 · Stability 48 · Valuation 81

Step 9 also carries one noted enhancement from January 1: group the
dashboard refresh **Details** by outcome instead of one line per
holding.

## Scope

### 1. Compute scorecards for all holdings, from the page

- A **“Compute durability scorecards”** button on the Holdings page
  computes a fresh scorecard for every holding that can have one,
  using the Step 8 engine and cached fundamentals. Ordinary actions
  happen in the page, never via terminal or curl.
- Computation is deterministic arithmetic over cached data, so it
  should take seconds, not minutes. Show progress (“Scoring 23 of
  51…”) with elapsed seconds, following the refresh-fundamentals
  pattern, in case a large portfolio makes it slow.
- Holdings that cannot be scored (ETFs, money-market, gold, no SEC
  record) get their explicit not-applicable or data-gap result stored
  and shown, not silently skipped.
- Scorecards persist append-only as in Step 8. Recomputing adds rows;
  the page shows the latest per ticker with its computed-at date.
- If fundamentals or prices are stale, say so on the card (“based on
  fundamentals fetched January 1; price as of December 31”) using the
  provenance Step 8 already returns. Never present a stale grade as
  fresh.

### 2. Durability on each holding card

- Each holding card gains a durability line: overall score, traffic
  light, and a plain word — **sturdy** (green), **mixed** (amber),
  **fragile** (red) — or “not scored yet,” “not applicable,” or
  “not enough data,” with the reason. Color is never the only signal;
  the word and number always appear.
- Traffic-light colors come from the shared design tokens. They must
  not reuse bucket colors: bucket color means bucket, black-on-white
  means chosen, traffic light means durability. If the existing
  warning/danger tokens fit, use them; add tokens rather than
  hard-coding colors in components.
- A **Details** disclosure on the card expands to the five tests:
  each test's score bar, plain-English reason (no trailing period,
  per the punctuation rule), and the key input values with units and
  periods — for example “net debt 1.2× EBITDA” or “free cash flow
  margin 14%.” Raw concept names and internal IDs stay out of the
  visible text, at most small muted support text.
- Data gaps are shown in plain English (“no SEC record for this
  ticker,” “foreign filer, partial evidence,” “valuation history
  unavailable until Keel has historical prices”), never as error
  codes alone.
- Confidence is shown as a plain phrase (“based on all five tests,”
  “based on three of five tests”) derived from the Step 8 confidence
  inputs, with a HelpTip explaining that confidence means data
  completeness, not certainty about the future.
- Add HelpTips and glossary entries for: durability score, debt load,
  cash generation, return on capital, earnings stability, valuation
  test, and sturdy/mixed/fragile. Visible text must make sense
  without opening the tip.

### 3. Sort and filter by durability

- Holdings sort gains **“Weakest durability first”** alongside the
  existing largest-first order. Not-applicable and unscored holdings
  sort last, labeled as such.
- Filter gains **sturdy / mixed / fragile / not scored** alongside
  the existing bucket filter and search. Filters combine.
- The point, in plain English: Paul can answer “which of my biggest
  holdings have the most fragile earnings?” in two clicks.

### 4. Plain-English explanation

Two layers, so the page never depends on a model being up:

- **Template summary (always available, deterministic).** Code picks
  the strongest and weakest scored tests and fills a sentence frame:
  “Debt is light and cash generation is strong; the weak spot is
  earnings stability.” Every number in it comes from the Step 8
  result. This is the fallback and the baseline.
- **AI explanation (on demand, per holding).** An “Explain” button on
  the expanded card asks the configured local model (fast model from
  configuration) to write two or three plain-English sentences from
  the computed facts only. Rules, same as AI-1/AI-2:
  - the model receives the scorecard facts with IDs; it may cite only
    supplied numbers; output is schema-validated and number-checked;
  - invalid output is rejected and regenerated once, then the
    template summary is shown with a plain note;
  - Ollama unavailable degrades to the template with a fix hint,
    never an error page;
  - the explanation is stored with the scorecard (model, prompt
    version, cited fact IDs) so reopening the card does not call the
    model again; recomputing the scorecard invalidates it;
  - no buy/sell/hold language. The explanation describes earnings
    durability; recommendations are the action queue's job, later.
- One model call per explanation, only when Paul asks. Never batch-
  explain all holdings automatically: 51 sequential calls is minutes
  of waiting for text he may not read.
- Prompt is versioned under `prompts/` (next AI label per
  `docs/ai-contracts.md`), with a synthetic example whose facts are
  all supplied, following the AI-1 prompt lessons.

### 5. Grouped refresh Details (noted enhancement)

- Dashboard refresh Details groups holdings by outcome:
  “40 fetched: APP, AMZN, …”, “9 data gaps: …”, “0 already fresh”
  (omit empty groups), each group expandable or wrapped readably.
  Foreign-filer partial evidence is its own group, distinct from
  no-SEC-record gaps, because the meaning differs.
- The summary line above Details is unchanged.

## API and contract

- Bulk compute endpoint (for example `POST /api/v1/scorecards/bulk`)
  or a documented loop over the existing POST — choose one, declare it
  in `docs/api/openapi.yaml`, bump the contract version deliberately,
  and record it in the next ADR. Report the exact shape in the
  handoff.
- Holdings response gains the latest scorecard summary per holding
  (score, traffic light, status, computed-at, confidence phrase
  inputs) or the page fetches scorecards separately — either is fine,
  declared in the contract. Do not make the page issue one request
  per holding.
- Explanation endpoint returns text, source (`template` or `ai`),
  model and prompt version when AI-written, and cited fact IDs.
- Local-only for real data, demo computes from synthetic fundamentals,
  non-local serves demo only, under existing guardrails. Browser
  inspection uses demo data only: verify `KEEL_DATA_SOURCE=demo`
  before starting any server for inspection.

## Tests

Synthetic data only. Cover at least:

- bulk compute stores a scorecard per scorable holding and explicit
  results for not-applicable/gap holdings; progress reporting;
- card rendering: sturdy/mixed/fragile words with scores, not-scored
  and not-applicable states, stale provenance wording, data-gap
  plain English, no trailing periods on descriptors;
- five-test details show inputs with units/periods and reasons;
- sort weakest-first with unscored last; durability filter combining
  with bucket filter and search;
- template summary picks strongest/weakest correctly, including ties
  and fewer than five scored tests;
- AI explanation: schema and number checking reject invented numbers,
  one regeneration, then template fallback; Ollama-down fallback;
  stored explanation reused without a second model call; recompute
  invalidates it; no recommendation language in the prompt contract;
- grouped refresh Details: grouping, empty groups omitted,
  foreign-filer group separate;
- accessibility: keyboard-operable disclosures and Explain button,
  traffic light never color-only, no horizontal overflow at 320px;
- demo mode end to end with synthetic scorecards.

## Out of scope

Tuning thresholds against Paul's sturdy/fragile judgments (Step 10),
price-history source, filing-text extraction, embeddings, Python
sidecar, watchlist, action queue, stress tests, theme tags, settings
UI, dashboard durability summary widget, committing or pushing.

## Acceptance

- Paul clicks one button on Holdings and every holding shows a
  durability grade or an honest reason it has none, with provenance
  dates.
- Expanding a card shows the five tests with scores, reasons, and
  input values he can sanity-check against the company.
- “Weakest durability first” plus the fragile filter surfaces the
  holdings most worth his attention.
- Explain produces two or three plain sentences citing only computed
  numbers, or falls back to the template with a plain note; the page
  works fully with Ollama stopped.
- Refresh Details reads as grouped outcomes, not fifty lines.
- Full suite, lint, typecheck, build, eval dry-run, and guardrails
  pass; demo data only in tests, fixtures, browser checks, and
  handoff; nothing committed or pushed by the implementation model.
