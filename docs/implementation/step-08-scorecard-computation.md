# Step 8 — Earnings-durability scorecard computation (Phase 2)

Status: prepared January 1, 2027, after Phase 1 and the UI design pass.
Paul approved the design pass first, then Step 8.

## Why, in plain English

Phase 1 answers: “Does my portfolio match my own bucket policy?”
Step 8 starts answering the next question for each company:

> **Is this company's profit sturdy or fragile?**

Example: a stock can look cheap because its price is only 12 times one
year of profit (a price-to-earnings ratio, or P/E, of 12). That is only
good news if the profit lasts. If the company is loaded with debt, its
reported profit never turns into cash, or earnings collapse every few
years, the low P/E may be a trap.

Keel therefore grades five things, each from 0 to 100:

1. **Debt load** — could the debts be paid from a few years of cash
   earnings, and is interest comfortably covered?
2. **Cash generation** — does reported profit turn into actual cash?
3. **Return on capital** — does the business earn a good return on the
   money tied up in it?
4. **Earnings stability** — steady profits, or wild swings and loss years?
5. **Valuation** — is today's price cheap or dear for the profit?

The five grades combine into one durability score using the configured
weights. Ordinary deterministic code computes every number. No AI model
is called in Step 8. Step 9 will show the scorecard on the Holdings page
and add a plain-English explanation; the explanation may only cite
numbers this step computed.

## First: audit the cached history

Before writing scoring code, check what the fundamentals cache actually
retained. The cache prunes SEC company-facts payloads to an allow-list of
concepts and a limited history window. This step needs:

- at least `scorecard.historyYears` (proposal: 5) annual observations
  for net income, revenue, operating cash flow, and capital spending;
- current and prior-year balance-sheet values for debt, cash, equity,
  and invested capital;
- operating income, depreciation/amortization, interest expense, income
  tax expense, and pre-tax income for the trailing twelve months (TTM:
  the most recent four quarters, or the latest full year when that is
  the cleanest available period);
- diluted earnings per share (EPS) history for stability checks.

If pruning dropped any needed concept or years, widen the allow-list or
history window first, bump the pruning version, and make rows pruned by
the old version count as stale so the next refresh refetches them.
Report exactly what was missing in the handoff. Do not score around a
missing concept by guessing zero.

### A known data gap: valuation versus own history

“Is today's P/E cheap compared with this company's own past P/E?”
needs **historical share prices**. Keel does not store any: it has the
latest imported price and SEC filing data. SEC filings give historical
earnings, not historical market prices.

So in Step 8:

- the valuation test scores today's trailing P/E against the configured
  ceilings (`classification.fitsPreferenceMaxPe` and
  `scorecard.maxPe`);
- the own-history percentile is reported as an explicit data gap,
  `price_history_unavailable`, never faked from today's price applied
  to old earnings (that would measure earnings growth, not past
  valuation);
- choosing a price-history source is a later decision for Paul. The
  parameter `scorecard.maxPeHistoryPercentile` stays in the registry,
  unused until then, and the handoff must say so plainly.

## The five tests

All thresholds, weights, anchors, and windows come from the parameter
registry and active profile. No magic numbers in scoring code. Existing
parameters are in `docs/parameters.md` section 8 and
`keel.config.yaml`; add the new ones listed under “New parameters”
below to the registry, config seed, and `docs/parameters.md` in the
same change. Values marked “proposal” are starting points for Paul to
tune in Step 10, not settled policy.

Each test returns: score 0–100 or `null`, status (`scored`,
`data_gap`, or `not_applicable`), the computed input values with units
and periods, the thresholds used, and a one-line plain-English reason
without a trailing period (the UI punctuation rule). Scores use smooth
interpolation between anchors, not cliff edges: a company just above a
threshold must not score wildly differently from one just below it.

### 1. Debt load

Plain terms: net debt is total debt minus cash. EBITDA is rough
operating cash earnings (operating income plus depreciation and
amortization). Net debt divided by EBITDA is “how many years of cash
earnings to pay off net debt.” Interest coverage is EBITDA divided by
interest expense: how many times over the company earns its interest
bill.

- Inputs: TTM EBITDA, total debt, cash, TTM interest expense.
- Sub-scores: leverage (net debt / EBITDA) and interest coverage,
  combined with configured sub-weights (proposal: 60/40).
- Anchors (proposals): leverage at or below 0 (net cash) scores 100;
  at `scorecard.maxNetDebtToEbitda` (3.0) scores 50; at twice that
  scores 0. Coverage at or above twice `scorecard.minInterestCoverage`
  (8.0) scores 100; at the minimum (4.0) scores 50; at 1.0 or below
  scores 0.
- Negative or zero EBITDA with positive net debt scores 0 for leverage
  with the reason stated; it is not a data gap. Missing debt, cash, or
  interest concepts are a data gap. Zero interest expense with positive
  EBITDA scores coverage 100.

### 2. Cash generation

Plain terms: free cash flow (FCF) is operating cash flow minus capital
spending — cash left after keeping the business running. FCF margin is
FCF divided by revenue. FCF conversion is FCF divided by net income:
for every $1 of reported profit, how many dollars of free cash arrived?

- Use three-year totals (proposal: `scorecard.cashWindowYears` = 3) for
  both ratios, so one odd year does not dominate. Example: profit of
  $100, $120, $80 over three years with FCF of $90, $110, $70 gives
  conversion 270/300 = 0.90.
- Sub-scores: FCF margin and FCF conversion, proposal sub-weights
  50/50.
- Anchors (proposals): margin at twice `scorecard.minFcfMarginPct`
  (10%) scores 100; at the minimum (5%) scores 50; at 0% or below
  scores 0. Conversion at 1.0 or above scores 100; at
  `scorecard.minFcfConversion` (0.7) scores 50; at 0 or below scores 0.
- If three-year net income is zero or negative, conversion is not
  meaningful: score the test on margin alone and say so in the reason.
  Missing cash-flow or capital-spending concepts are a data gap.

### 3. Return on capital

Plain terms: return on invested capital (ROIC) asks what return the
business earns on the money tied up in it. Invested capital here is
total debt plus shareholders' equity minus cash. NOPAT is operating
income after tax: operating income × (1 − effective tax rate), with the
effective rate bounded to a configured range (proposal: 0–40%) so one
strange tax year cannot produce nonsense.

- Inputs: TTM operating income, TTM tax expense and pre-tax income,
  debt, equity, and cash now and one year ago; use average invested
  capital when both years exist.
- Anchors (proposals): ROIC at twice `scorecard.minRoicPct` (20%)
  scores 100; at the minimum (10%) scores 50; at 0% or below scores 0.
- Negative or near-zero invested capital (for example after large
  buybacks) makes ROIC meaningless: return `not_applicable` with the
  reason, do not emit a huge or negative score. “Near-zero” is
  relative, not an absolute dollar amount (clarified January 1, 2027):
  invested capital at or below
  `scorecard.minInvestedCapitalPctOfAssets` (proposal: 1%) of total
  assets is not applicable. A fixed $1 cutoff would let a huge company
  with a trivially small denominator produce an absurd ROIC. If total
  assets are unavailable, fall back to invested capital at or below
  zero. Missing equity or operating-income concepts are a data gap.

### 4. Earnings stability

Plain terms: look at annual profit over the history window. Steady
growth is sturdy; alternating profits and losses is fragile.

- Inputs: annual net income for up to `scorecard.historyYears` years
  (proposal: 5), requiring at least
  `scorecard.minAnnualObservations` (proposal: 3) or the test is a
  data gap. Record how many years were actually used.
- Variability is the standard deviation of annual net income divided
  by the mean absolute annual net income. (Using mean absolute value
  keeps the ratio sane when some years are losses.)
- Anchors (proposals): variability at or below half of
  `scorecard.maxEarningsVariability` (0.175) scores 100; at the ceiling
  (0.35) scores 50; at twice the ceiling (0.70) or above scores 0.
- Each loss year in the window subtracts a configured penalty
  (proposal: `scorecard.lossYearPenaltyPoints` = 15), floor 0. If every
  year is a loss, the score is 0 with the reason stated.
- Revenue variability may be reported as supporting evidence but does
  not change the score in Step 8.

### 5. Valuation

Plain terms: trailing P/E is the share price divided by the last
twelve months of earnings per share — dollars paid per $1 of annual
profit.

- Inputs: latest imported price (with its date) and TTM diluted EPS,
  reusing the existing trailing P/E computation. Stale price is
  flagged exactly as elsewhere; never silently reuse an old price.
- Anchors (proposals): P/E at or below
  `classification.fitsPreferenceMaxPe` (25) scores 100 down to a
  configured excellent point (proposal:
  `scorecard.valuationExcellentPe` = 12 scores 100, 25 scores 70);
  at `scorecard.maxPe` (35) scores 40; at twice `scorecard.maxPe`
  (70) or above scores 0. Interpolate smoothly between anchors.
- Negative or zero EPS: valuation is `not_applicable` with the reason
  “no trailing profit to value against,” not a score of 0 — a
  loss-making company is already punished by the stability and cash
  tests. Missing price or EPS is a data gap.
- Own-history percentile: explicit data gap
  `price_history_unavailable`, as explained above.

## Overall score and confidence

- Overall durability score is the weighted average of scored tests,
  renormalizing weights over the tests that scored. Example: if
  valuation is not applicable and the other four each weigh 20, each
  counts as 25.
- Require at least `scorecard.minScoredTests` scored tests (proposal:
  3). Below that, overall score is `null` and the result says which
  tests are missing. Never present a confident-looking score built on
  one test.
- Traffic light from `scorecard.trafficLight.greenMinScore` (70) and
  `amberMinScore` (45), applied per test and overall.
- Confidence is deterministic, not an AI opinion: it reflects data
  completeness — fraction of tests scored, years of history available,
  foreign-filer partial evidence, and price/fundamentals freshness.
  Define the formula in code with configured weights, and return the
  inputs so the UI can explain it.
- Every result names its profile/policy version, computation version,
  fundamentals fetched-at time, price date, and the periods used, so a
  later reader can tell exactly what the score rested on.

## Who gets a scorecard

- Operating companies with cached fundamentals: scored as above.
- Banks, insurers, and similar financial companies (identify by SIC
  code ranges in configuration): debt, free cash flow, and ROIC do not
  mean the same thing, because borrowing and lending are the business.
  Mark those tests `not_applicable` with a plain-English reason rather
  than emitting misleading grades. Stability and valuation may still
  score. This is a known simplification; a financials-specific
  scorecard is future work, not Step 8.
- Foreign filers with partial evidence: score what the data supports,
  gap the rest, lower confidence. Never fill gaps from model memory.
- ETFs, mutual funds, money-market funds, gold, and cash: no company
  earnings of their own, so `not_applicable` overall with the reason.
  This matches the glossary.
- Tickers with no SEC record: explicit data gap, no score.

## Storage and API

- New append-only migration for a `scorecards` table (the data
  dictionary already reserves it): ticker, computed-at, profile
  version, computation version, overall score, traffic light,
  confidence, per-test results as structured JSON, data gaps, input
  provenance (fundamentals fetched-at, price date, periods). History is
  append-only; recomputing adds a row, never rewrites one.
- Implement the existing Phase 2 stub endpoints for real:
  `POST /api/v1/scorecards` computes and stores a scorecard for a
  ticker; `GET /api/v1/scorecards/{ticker}` returns the latest.
  Replace the `LaterPhaseResult` stub shape with a declared scorecard
  schema in `docs/api/openapi.yaml`, bump the contract version
  deliberately, and record the change in a new ADR (next number after
  0013). Report the exact response shape in the handoff.
- Local-only, like the rest of real-data work. Demo mode computes from
  synthetic fundamentals only and never calls SEC. Non-local
  deployment serves demo data only, under the existing guardrails.
- No UI in Step 8 beyond what already exists. Step 9 adds the Holdings
  display and explanation. (Step 9 also carries a noted enhancement:
  group the dashboard refresh Details by outcome — for example “39
  already fresh: APP, AMZN, …” — instead of one line per holding.)

## New parameters (proposals for Paul to tune)

Add to registry, `keel.config.yaml`, and `docs/parameters.md`, each
with type, default, allowed range, and effect:

| Parameter | Default | Meaning |
| --- | --- | --- |
| `scorecard.historyYears` | 5 | Annual observations wanted for stability |
| `scorecard.minAnnualObservations` | 3 | Minimum years before stability scores |
| `scorecard.cashWindowYears` | 3 | Years totaled for cash ratios |
| `scorecard.lossYearPenaltyPoints` | 15 | Stability points lost per loss year |
| `scorecard.valuationExcellentPe` | 12 | P/E scoring 100 on valuation |
| `scorecard.minScoredTests` | 3 | Minimum scored tests for an overall score |
| `scorecard.debtSubWeight.leverage` / `.coverage` | 60 / 40 | Debt sub-score split, sum 100 |
| `scorecard.cashSubWeight.margin` / `.conversion` | 50 / 50 | Cash sub-score split, sum 100 |
| `scorecard.effectiveTaxRateMinPct` / `MaxPct` | 0 / 40 | Bounds for NOPAT tax rate |
| `scorecard.minInvestedCapitalPctOfAssets` | 1 | ROIC not applicable at or below this share of total assets |
| `scorecard.financialSicRanges` | configured list | SIC ranges treated as financials |

Anchor multipliers (for example “twice the gate scores 100”) must also
be parameters or named constants in one scoring module with tests —
not scattered literals. Prefer parameters where Paul might plausibly
tune; name the rest clearly.

## Tests

Synthetic companies only; no real tickers, labels, or values in code,
fixtures, or handoff. Cover at least:

- a sturdy synthetic company scoring green overall, and a fragile one
  (heavy debt, weak cash conversion, loss years) scoring red, with
  hand-computed expected values in the test comments;
- interpolation between anchors, including just-above/just-below a gate;
- negative EBITDA, zero interest, negative EPS, all-loss history,
  negative invested capital, and missing-concept data gaps;
- fewer than the minimum scored tests producing a null overall score;
- weight renormalization when a test is not applicable;
- a synthetic bank SIC producing not-applicable debt/cash/ROIC tests;
- foreign-filer partial data lowering confidence without inventing
  values;
- pruning audit: needed concepts and history years survive pruning,
  and old-pruning-version rows count as stale if the allow-list grew;
- API contract: POST stores, GET returns latest, demo mode uses
  synthetic data only, non-local refuses real data;
- determinism: same inputs and profile produce byte-identical scores.

## Out of scope

Holdings-page display and AI explanation (Step 9), tuning thresholds
against Paul's sturdy/fragile judgments (Step 10), price-history
source selection, filing-text extraction, embeddings, Python sidecar,
watchlist, action queue, stress tests, theme tags, settings UI,
committing or pushing.

## Acceptance

- For a synthetic sturdy company and a synthetic fragile company, Keel
  computes five test scores and an overall durability score that match
  hand calculations, with every input value, period, and threshold
  visible in the result.
- Missing or inapplicable data produces explicit gaps and reasons,
  never guessed numbers; valuation history is an honest data gap.
- Overall score is null when too few tests scored; confidence reflects
  completeness.
- Scorecards persist append-only with profile and computation
  versions; POST/GET endpoints match the revised OpenAPI contract and
  ADR.
- Demo data only in tests, fixtures, browser checks (verify
  `KEEL_DATA_SOURCE=demo` before any UI inspection), and handoff.
- Full suite, lint, typecheck, build, eval dry-run, and guardrails
  pass. Nothing committed or pushed by the implementation model.
