# Parameter registry

Every tunable value in Keel lives here: name, group, type, default, allowed
range, effect, and consuming features. The seed values are in
[`../keel.config.yaml`](../keel.config.yaml), which must match this document.
Background: [trd.md](trd.md); bucket policy meaning:
[policy-spec.md](policy-spec.md).

This document is self-contained for Paul and for Copilot. Examples use
fictional dummy data only. Defaults are starting proposals for Paul to
edit, not financial advice — except where a December 28, 2026 decision has
settled one, marked A1–A5.

## 1. The configuration contract

- **No hard-coded magic numbers in business logic.** Anything Paul might
  reasonably tune is a parameter in this registry. A hard-coded threshold
  is a defect.
- **One registry.** Code generates the settings UI and validation from the
  same definitions this document describes, so documentation, UI, and
  behavior cannot drift apart.
- **Schema validation at every boundary.** A “schema” is the exact agreed
  format: field names, types, allowed values. Zod validates in TypeScript
  (Phase 1); Pydantic validates the same JSON Schema in Python (Phase 2).
  Out-of-range, wrongly typed, or mutually inconsistent values — a bucket
  minimum above its maximum, bucket targets that cannot sum to 100% — are
  rejected with field-level errors, never silently clamped.
- **“Allowed range” is not the policy band.** The registry’s allowed range
  is the validation range for a parameter value itself — for example,
  `policy.fitsPreference.targetPct` may be set to any value from 0 to 100
  (broadened from the TRD registry’s 0–80 on December 29, 2026, at Paul’s
  direction; the same applies to every bucket target/min/max parameter).
  The bucket’s policy band is separate: `minPct` to `maxPct` (30 to 45 in
  profile v1), and validation also requires
  `minPct ≤ targetPct ≤ maxPct`. So with the current band, the effective
  choices for that target are 30–45, even though the parameter’s standalone
  allowed range is wider. The same distinction applies to cash: allowed
  values 0–100, policy band 5–15 in profile v1.
- **Units are part of the type.** `pct` means percentage points (38.5 means
  38.5%, never 0.385). `ratio` is unitless. `usd` is dollars in the UI and
  integer cents in storage. Durations carry their unit in the name
  (`Days`, `Weeks`). `count` is a whole number; `score` is 0–100; `bool`
  is true/false; `enum` is one of a fixed list of words.
- **Defaults never overwrite Paul's choices.** Changing a default in a
  later release does not change a value Paul set in his active profile.
- **Every output names its profile.** Snapshots, scorecards, stress tests,
  action cards, and watchlist screens record the configuration profile
  version and dataset provenance that produced them.

## 2. Storage, precedence, preview, rollback, audit

| Layer | Role |
| --- | --- |
| `keel.config.yaml` | Human-readable seed and export format, checked into the repo with defaults and comments. Importable and exportable from the UI. Never contains positions, balances, or API keys. |
| Policy profiles (SQLite) | The live, versioned source of truth. Each apply creates a new immutable profile version; one is active; history is retained. |
| Settings UI | Grouped editors generated from the registry: controls bounded by allowed ranges, unit labels, inline validation, “changed from default” markers, per-parameter reset. |
| Audit log | Who, what, when, old value, new value, for every apply, rollback, import, and preset load, with the full diff. The AI may suggest a change; only Paul applies one. |

Precedence is fixed: **active profile > `keel.config.yaml` seed > registry
defaults**. Environment variables are reserved for deployment concerns
(mode, ports, API keys) and never carry tuning parameters, so behavior
cannot change invisibly between runs.

**Preview before apply.** Editing any parameter first shows a preview
against the latest snapshot: conformity score and violations under the
proposed settings versus the active ones, which rules start or stop firing,
and, for action-queue and watchlist parameters, how many cards or
candidates would appear, disappear, or change size. Preview is a pure
function of positions, classifications, and the proposed profile; it writes
nothing.

**Apply** creates the new profile version, recomputes conformity, and
writes the audit entry atomically (all or nothing). Applying never trades:
it changes the yardstick, not the holdings. See the worked timeline in
[policy-spec.md](policy-spec.md) Section 8.

**Rollback** is the same flow in reverse: pick a prior version, preview its
effect against today's positions, apply. History is never rewritten.

**Presets** are starting points, not modes. Loading one fills the editor
and shows a preview; nothing changes until applied. Presets: Current Mix
(bands centered on recent weights), Balanced (adopted as profile v1,
decision A1), Defensive (higher cash floor, tighter caps). Profiles export
to YAML for backup or diffing; import re-validates against the current
registry, and unknown keys are reported, never dropped silently.

Worked example (fictional $100,000 portfolio, speculative tail at 9.4%):
lowering `policy.speculativeTail.maxPct` from 10 to 8 previews a 1.4 pp
breach (about $1,400) and a lower score, writing nothing. Applying makes
the breach real against the unchanged holdings and raises a trim flag with
a suggested dollar amount and funding source in the starting
`sized_with_funding` mode. Rolling back restores the 10% cap and the
earlier score. Setting a bucket minimum of 12 with a maximum of 8 is
rejected with a “minimum exceeds maximum” field error.

## 3. No dead knobs

Every parameter in this registry must be wired to behavior and covered by a
test that flips it and observes the change. The registry audit test fails
if a parameter has no consumer. Adding a parameter means adding its row
here first — name, group, type, default, range, unit, consumer, and
flip-test — then wiring it. A parameter with no consumer, or a threshold
hard-coded in code instead of registered here, is a defect.

## 4. Safety invariants are not parameters

The following are architecture, not preferences. No parameter can enable
them, and attempts to configure them are validation errors covered by
tests:

- Trade execution. It does not exist in the code.
- Sending real positions to a hosted model. The provider layer refuses
  payloads marked as containing real positions.
- Publishing real portfolio data to a non-local deployment. Selecting the
  data source is configuration (`data.portfolioSource`); the rule that
  non-local deployments may only select `demo` is not. Missing or
  ambiguous deployment environment fails closed.
- Displaying an AI claim without evidence and confidence. Validators drop
  such claims.
- Storing real data in a cloud database. Real data lives in the local
  SQLite file.
- Recommendations on stale data. Freshness budgets are parameters
  (Section 12), but the block itself cannot be switched off: past its
  budget, a dataset blocks action cards and is named in the UI.

## 5. Portfolio policy (Phase 1 conformity)

Adopted as profile v1 (decision A1). Meaning and examples:
[policy-spec.md](policy-spec.md).

| Parameter | Type | Default | Allowed range | Effect / consumers |
| --- | --- | --- | --- | --- |
| `policy.fitsPreference.targetPct` | pct | 38 | 0–100, min ≤ target ≤ max | Core bucket target; conformity, action queue |
| `policy.fitsPreference.minPct` | pct | 30 | 0–100, ordered | Core bucket band floor |
| `policy.fitsPreference.maxPct` | pct | 45 | 0–100, ordered | Core bucket band ceiling |
| `policy.qualityExpensive.targetPct` | pct | 27 | 0–100, ordered | Rich-multiple bucket target; conformity |
| `policy.qualityExpensive.minPct` | pct | 20 | 0–100, ordered | Rich-multiple bucket band floor |
| `policy.qualityExpensive.maxPct` | pct | 35 | 0–100, ordered | Rich-multiple bucket band ceiling |
| `policy.speculativeTail.targetPct` | pct | 7 | 0–100, target ≤ max | Speculative tail target; conformity, trim flags |
| `policy.speculativeTail.maxPct` | pct | 10 | 0–100 | Speculative tail cap |
| `policy.diversifiers.targetPct` | pct | 28 | 0–100, ordered | Ballast target including cash and gold; conformity |
| `policy.diversifiers.minPct` | pct | 20 | 0–100, ordered | Ballast band floor |
| `policy.diversifiers.maxPct` | pct | 35 | 0–100, ordered | Ballast band ceiling |
| `policy.cash.targetPct` | pct | 10 | 0–100, ordered | Money-market cushion target; conformity, funding source |
| `policy.cash.minPct` | pct | 5 | 0–100, ordered | Cash floor; below it, “thin cushion” |
| `policy.cash.maxPct` | pct | 15 | 0–100, ordered | Cash ceiling; above it, cash drag |
| `policy.singleNameCapPct` | pct | 5 | 3–20 | Maximum one company position, aggregated across accounts; cash, gold, ETFs, and mutual funds exempt; conformity, cards |
| `policy.themeCapPct.ai_datacenter` | pct | 55 | 20–90 | AI/data-center theme concentration cap; conformity, watchlist |
| `policy.minMeaningfulPositionPct` | pct | 0.5 | 0–2 | Below this, “too small to matter” flag; action queue |
| `policy.unclassifiedTolerancePct` | pct | 0 | 0–2 | Unclassified weight tolerated before violation |
| `policy.unclassifiedGraceDays` | days | 7 | 0–30 | Grace period before unclassified weight violates |

Cross-field rule: the four bucket targets (fits-preference,
quality-expensive, speculative tail, diversifiers) must sum to 100. Cash is
a sub-bucket of diversifiers and is excluded from that sum.

## 6. Conformity scoring (Phase 1)

Formula and worked examples: [policy-spec.md](policy-spec.md) Section 5.

| Parameter | Type | Default | Allowed range | Effect / consumers |
| --- | --- | --- | --- | --- |
| `conformity.ruleWeight.*` (per rule) | ratio | bands 1, caps 2 | 0–5 each | Relative cost of each violation in the score |
| `conformity.tolerancePp.bands` | pct (pp) | 5 | 0.5–10 | Distance outside a band at which its penalty saturates |
| `conformity.tolerancePp.caps` | pct (pp) | 3 | 0.5–10 | Distance beyond a cap at which its penalty saturates |
| `conformity.severityPp.warn` | pct (pp) | 1 | 0.1–10, warn ≤ critical | Violation severity label and ranking |
| `conformity.severityPp.critical` | pct (pp) | 3 | 0.1–10, ordered | Critical severity label and ranking |
| `conformity.deductionCurve` | enum | `linear` | `linear`, `quadratic`, `step` | Penalty shape versus distance outside the band |
| `conformity.driftLookbackDays` | days | 30 | 7–365 | Default drift-attribution window |

Seeded rule weights in `keel.config.yaml`: `fitsPreferenceBand`,
`qualityExpensiveBand`, `diversifiersBand`, and `cashBand` at 1;
`speculativeTailCap`, `singleNameCap`, and `themeCap` at 2;
`unclassifiedMax` and `accountConcentration` at 1. The score denominator is the sum of weights for rules actually evaluated; with all nine seeded rules evaluated, the total is 12.

## 7. Classification (Phase 1)

Workflow: [policy-spec.md](policy-spec.md) Section 7. Confidence is
strength of evidence, never a probability that a stock rises.

| Parameter | Type | Default | Allowed range | Effect / consumers |
| --- | --- | --- | --- | --- |
| `classification.fitsPreferenceMaxPe` | ratio | 25 (decided Dec 30, 2026) | 5–60 | Trailing P/E ceiling for fits-preference; above it, durable quality is quality-expensive |
| `classification.peCeilingMarginPct` | pct of the ceiling | 10 | 0–50 | A trailing P/E within this share of the ceiling forces review regardless of model confidence |
| `classification.autoAcceptConfidence` | ratio | 0.65 | 0.50–0.95 | Below this, an AI-1 result goes to the review queue |
| `classification.overridePersistence` | enum | `until_changed` | `until_changed`, `expires` | Whether user overrides ever lapse |
| `classification.overrideExpiryDays` | days | 365 | 30–1095 | Expiry period when persistence is `expires` |
| `classification.deterministicRulesFirst` | bool | true | true / false | Clear cases classified in code before AI-1 is called |

## 8. Earnings-durability scorecard (Phase 2)

Five tests — debt, cash generation, return on capital, earnings stability,
valuation — scored from filing data computed deterministically. Plain
terms: EBITDA is rough operating cash earnings; free cash flow (FCF) is
operating cash flow minus capital expenditure; ROIC is return on invested
capital; P/E is dollars paid per $1 of annual earnings.

| Parameter | Type | Default | Allowed range | Effect / consumers |
| --- | --- | --- | --- | --- |
| `scorecard.testWeight.debt` | pct | 20 | 0–50, five weights sum to 100 | Debt test weight in the verdict |
| `scorecard.testWeight.cash` | pct | 20 | 0–50, sum = 100 | Cash-generation test weight |
| `scorecard.testWeight.roic` | pct | 20 | 0–50, sum = 100 | Return-on-capital test weight |
| `scorecard.testWeight.stability` | pct | 20 | 0–50, sum = 100 | Earnings-stability test weight |
| `scorecard.testWeight.valuation` | pct | 20 | 0–50, sum = 100 | Valuation test weight |
| `scorecard.historyYears` | count | 5 (proposal) | 3–10 years | Annual net-income history requested for stability |
| `scorecard.minAnnualObservations` | count | 3 (proposal) | 2–5, no greater than `historyYears` | Minimum annual observations before stability can score |
| `scorecard.cashWindowYears` | count | 3 (proposal) | 1–10 years | Annual periods totaled for cash-generation ratios |
| `scorecard.lossYearPenaltyPoints` | score | 15 (proposal) | 0–50 points per loss year | Stability points deducted for each loss year |
| `scorecard.valuationExcellentPe` | ratio | 12 (proposal) | 1–60; below both valuation ceilings | P/E at or below this point gets the strongest valuation score |
| `scorecard.minScoredTests` | count | 3 (proposal) | 1–5 tests | Minimum scored tests required for an overall score |
| `scorecard.debtSubWeight.leverage` | pct | 60 (proposal) | 0–100, debt sub-weights sum to 100 | Leverage share of the debt test |
| `scorecard.debtSubWeight.coverage` | pct | 40 (proposal) | 0–100, debt sub-weights sum to 100 | Interest-coverage share of the debt test |
| `scorecard.cashSubWeight.margin` | pct | 50 (proposal) | 0–100, cash sub-weights sum to 100 | FCF-margin share of the cash test |
| `scorecard.cashSubWeight.conversion` | pct | 50 (proposal) | 0–100, cash sub-weights sum to 100 | FCF-conversion share of the cash test |
| `scorecard.effectiveTaxRateMinPct` | pct | 0 (proposal) | 0–40 | Lower bound for the effective tax rate used in NOPAT |
| `scorecard.effectiveTaxRateMaxPct` | pct | 40 (proposal) | 0–40, at least the minimum | Upper bound for the effective tax rate used in NOPAT |
| `scorecard.minInvestedCapitalPctOfAssets` | pct | 1 (proposal) | 0–25 | ROIC is not applicable when invested capital is at or below this percentage of total assets; if assets are unavailable, the cutoff is zero |
| `scorecard.financialSicRanges` | list | 6000–6799 (proposal) | SIC ranges from 0–9999, start ≤ end | Marks financial companies whose debt, cash-flow, and ROIC tests are not applicable |
| `scorecard.confidenceWeight.testCoverage` | pct | 40 (proposal) | 0–100, confidence weights sum to 100 | Confidence contribution from the fraction of tests with scores |
| `scorecard.confidenceWeight.historyCoverage` | pct | 20 (proposal) | 0–100, confidence weights sum to 100 | Confidence contribution from annual-history coverage |
| `scorecard.confidenceWeight.foreignEvidence` | pct | 15 (proposal) | 0–100, confidence weights sum to 100 | Confidence contribution adjusted for partial foreign-filer evidence |
| `scorecard.confidenceWeight.priceFreshness` | pct | 10 (proposal) | 0–100, confidence weights sum to 100 | Confidence contribution from imported-price freshness |
| `scorecard.confidenceWeight.fundamentalsFreshness` | pct | 15 (proposal) | 0–100, confidence weights sum to 100 | Confidence contribution from cached-fundamentals freshness |
| `scorecard.maxNetDebtToEbitda` | ratio | 3.0 | 0.5–6.0 | Leverage gate; debt test, watchlist quality gate |
| `scorecard.minInterestCoverage` | ratio | 4.0 | 1.01–10 | Debt-service gate; debt test |
| `scorecard.minFcfMarginPct` | pct | 5 | 0.1–30 | Cash-generation gate; cash test, watchlist |
| `scorecard.minFcfConversion` | ratio | 0.7 | 0.01–1, strictly below 1 | FCF divided by net income floor; cash test |
| `scorecard.minRoicPct` | pct | 10 | 0.1–30 | Return-on-capital gate; ROIC test, watchlist |
| `scorecard.maxEarningsVariability` | ratio | 0.35 | 0.05–1.0 | Earnings variability ceiling; stability test |
| `scorecard.maxPe` | ratio | 35 | 10–80 | Absolute valuation ceiling |
| `scorecard.maxPeHistoryPercentile` | pct | 70 | 10–95 | Valuation ceiling versus the company's own history |
| `scorecard.trafficLight.greenMinScore` | score | 70 | 0–100, green ≥ amber | Green cutoff per test and overall |
| `scorecard.trafficLight.amberMinScore` | score | 45 | 0–100, ordered | Amber cutoff; below it is red |

The additions marked **proposal** are starting defaults for Paul to tune in
Step 10, not settled policy. Confidence is deterministic: it combines scored
test coverage, annual-history coverage, foreign-filer evidence, price
freshness, and fundamentals freshness using the configured confidence weights.
`scorecard.maxPeHistoryPercentile` remains registered but is unused until a
historical price source is approved; the company-specific historical P/E
percentile is reported as a `price_history_unavailable` data gap in Step 8.

## 9. Stress tests (Phase 3)

A “shock” is an assumed percentage change applied to a theme, sector,
bucket, or single holding. Nothing computes until Paul approves the shock
table. “Beta” is movement per 1% market move; noisy beta estimates are
shrunk toward 1.0.

| Parameter | Type | Default | Allowed range | Effect / consumers |
| --- | --- | --- | --- | --- |
| `stress.presetShockPct.*` (per scenario/theme) | pct | scenario library defaults | −90–100 | Default shock sizes; the library is editable |
| `stress.betaWindowTradingDays` | days | 252 | 60–756 | Beta estimation window |
| `stress.betaShrinkageToOne` | ratio | 0.5 | 0–1 | Shrinks noisy betas toward 1.0 |
| `stress.reverseTargetLossPct` | pct | 15 | 1–50 | Loss level the reverse stress test solves for |

The seed YAML names the preset scenarios (AI capital-expenditure slowdown,
rates up, oil down, China tariffs, multiple compression) with editable
starting shocks. These are scenario assumptions, not forecasts.

## 10. Action queue (Phase 4)

Decision cards, not orders. Starting mode is `sized_with_funding` (decision
A2, revised December 29, 2026): a card flags the issue, includes a suggested
dollar amount, and names the funding source. Amount and funding source are
computed or selected by deterministic code, subject to the minimum-trade,
turnover, rounding, account-location, cash-floor, bucket-headroom, and
freshness constraints below. A “trim card” suggests reducing a position —
selling part, not all — by that suggested amount and names where the
proceeds would go. `flags_only` and `sized` remain lower-assertiveness
options. Keel never trades; Paul approves, rejects, or defers each card with
a reason.

| Parameter | Type | Default | Allowed range | Effect / consumers |
| --- | --- | --- | --- | --- |
| `actionQueue.assertivenessMode` | enum | `sized_with_funding` (A2 revised) | `flags_only`, `sized`, `sized_with_funding` | How directive cards are; starting cards include amount and funding source |
| `actionQueue.fundingSourcePreference` | enum/list | proposal: cash above floor, then overweight bucket, then weakest scorecard | ordered known sources | Deterministic funding-source selection for buys; proceeds destination for trims/sells |
| `actionQueue.minTradeUsd` | usd | 1000 | 0–50000 | Smallest suggestion worth surfacing, in dollars |
| `actionQueue.minTradePct` | pct | 0.25 | 0–5 | Smallest suggestion worth surfacing, in percent |
| `actionQueue.maxTurnoverPctPerMonth` | pct | 5 | 0.5–25 | Turnover budget: cap on total suggested trading per month, so the queue cannot become a churn machine |
| `actionQueue.maxCardsPerWeek` | count | 3 | 1–20 | Attention budget; highest-ranked cards only |
| `actionQueue.confidenceFloor` | ratio | 0.60 | 0.30–0.95 | Below this, no card is generated |
| `actionQueue.rejectionCooldownDays` | days | 30 | 0–180 | Quiet period after Paul rejects a similar card |
| `actionQueue.counterargumentRequired` | bool | true | true / false | Each card must carry the strongest case against itself |
| `actionQueue.accountPreference.*` | enum | speculative → Roth | per account class | Account-location preference across Rollover, SEP, and Roth accounts |
| `actionQueue.sizeRoundingUsd` | usd | 100 | 1–5000 | Suggested sizes rounded to this increment |
| `actionQueue.staleDataBlockDays.prices` | days | 1 | 0–30 | Price staleness past which cards are blocked |
| `actionQueue.staleDataBlockDays.positions` | days | 7 | 0–30 | Position staleness past which cards are blocked |

## 11. Watchlist (Phase 5)

Decision A3 was revised on December 29, 2026: watchlist discovery uses
**bucket-specific lanes**, not only a quality-at-a-price screen. Each lane
maps to an intended bucket and has its own enablement, quota, gates, ranking
criteria, entry triggers, and removal triggers. Candidates are ranked only
within their lane; a candidate qualifying for several lanes is deduplicated
under one primary lane chosen by deterministic rules. Theme, sector, bucket-
headroom, liquidity, overlap, and data-freshness constraints apply across
lanes. Lane starting values below are proposals for Paul’s review.

- **Fits-preference lane:** best quality at a price anywhere — durable
  earnings, cash generation, acceptable leverage/return on capital, and
  valuation ceilings.
- **Quality-expensive lane:** quality gates pass but valuation is currently
  too rich for fits-preference; the point is to watch for an entry price,
  earnings catch-up, or other trigger, not to recommend buying now.
- **Diversifiers lane:** ballast and portfolio-gap fit come first — lower
  correlation/beta/volatility, defensive cash generation, sector/theme gaps,
  and overlap limits — with a quality floor so “different” does not mean
  “weak.”
- **Speculative-tail lane:** future optionality rather than current earnings,
  judged by evidence such as revenue growth, cash runway, dilution, market
  size, and dated milestones. This lane is deliberately constrained by tail
  headroom and a small quota so it cannot become a hype feed.
- **Cash lane:** optional money-market/Treasury-bill substitutes judged by
  yield, fees, liquidity, and safety. Disabled in the starting proposal
  because those instruments are outside the equity screening universe.

| Parameter | Type | Default | Allowed range | Effect / consumers |
| --- | --- | --- | --- | --- |
| `watchlist.universe` | enum/list | S&P 500 + Nasdaq-100 | named universes / custom list | Screening universe definition |
| `watchlist.lanes.*.enabled` | bool | fits/quality-expensive/diversifiers/speculative on; cash off | true/false per lane | Turns each bucket lane on or off |
| `watchlist.lanes.*.maxAdditionsPerWeek` | count | proposal: 2 / 1 / 1 / 1 / 0 by lane above | 0–20 each | Per-lane quota; total additions still capped below |
| `watchlist.lanes.fitsPreference.*` | bool/ratio/pct | quality + valuation gates below | per gate | Quality-at-a-price lane criteria |
| `watchlist.lanes.qualityExpensive.*` | bool/ratio/pct | quality gates pass; valuation above fits ceiling, below lane ceiling; entry trigger required | per gate | Watch-for-entry-price lane criteria |
| `watchlist.lanes.diversifiers.*` | ratio/pct | proposal: beta, correlation, volatility, overlap, and quality-floor gates | per gate | Ballast/gap-fit lane criteria |
| `watchlist.lanes.speculativeTail.*` | ratio/pct/days | proposal: growth, cash-runway, dilution, milestone, and tail-headroom gates | per gate | Optionality lane criteria; strictest quota/removal |
| `watchlist.lanes.cash.*` | pct/usd | proposal: yield, fee, liquidity, and safety gates; disabled | per gate | Cash-substitute lane criteria |
| `watchlist.requireBucketHeadroom` | bool | true | true/false | Suppress additions for a bucket already above its band/cap unless Paul overrides in preview |
| `watchlist.minMarketCapUsd` | usd | 2,000,000,000 | 100,000,000–100,000,000,000 | Size floor for candidates (market cap is share price times shares outstanding) |
| `watchlist.qualityGates.*` | bool/ratio | GAAP profit required, FCF above 0, leverage and ROIC per scorecard | per gate | Fits-preference and quality-expensive addition gates; reuse scorecard thresholds by default |
| `watchlist.valuationCeiling.*` | ratio/pct | per scorecard | per gate | Fits-preference P/E and history-percentile ceilings; quality-expensive lane uses its own higher watch ceiling |
| `watchlist.themeCapPct.*` | pct | theme 55 | 5–90 | No additions that breach theme caps |
| `watchlist.sectorCapPct.*` | pct | none set initially | 5–90 | No additions that breach sector caps, once set |
| `watchlist.maxAdditionsPerWeek` | count | 3 | 1–20 | Total addition suggestions surfaced per screen across lanes |
| `watchlist.removalTriggers.*` | enum/ratio | quality, valuation, expiry | per trigger | Lane-specific removal on deterioration, valuation/trigger failure, milestone miss, or staleness |
| `watchlist.candidateExpiryDays` | days | 90 | 7–365 | Unacted candidate expires and must re-qualify |
| `watchlist.entryTriggerTypes` | list | price, earnings, guidance | subset of known types | Monitored entry-trigger types |
| `watchlist.entryTriggerDiscountPct` | pct | 15 | 0–50 | Price-discount depth for price entry triggers |
| `watchlist.maxOverlapWithHoldingsPct` | pct | 50 | 0–100 | Fund look-through overlap limit versus current holdings |
| `watchlist.reviewCadenceDays` | days | 7 | 1–90 | Screen and watchlist review frequency |

## 12. AI, model, and data (Phase 1 for AI-1/AI-2/AI-10)

Specific models are chosen by evaluation tests on Paul's Mac and then set
here (decision A4); the seed YAML carries placeholders, never a hard-coded
winner. “Temperature” is sampling randomness: low for extraction and
classification, higher for counterarguments. Prompts are versioned files in
the repository; changing a prompt requires an evaluation run. Ollama is
the runtime Keel calls; LM Studio is an optional learning sandbox with no
Keel dependency.

| Parameter | Type | Default | Allowed range | Effect / consumers |
| --- | --- | --- | --- | --- |
| `ai.model.*` (per AI point) | string | Section 5 model plan: primary 27B–31B class, fast 9B–12B class, small embedder; exact names set by evals (A4) | installed Ollama models | Model swap by configuration, never code |
| `ai.explanationQueueConcurrency` | count | 1 | 1–4 parallel requests | Maximum simultaneous on-demand/prepared AI-10 explanations; keep at 1 until local-model evidence supports more |
| `ai.scorecardExplanationMaxOutputTokens` | count | 256 tokens | 64–512 | Caps short AI-10 explanation output |
| `ai.scorecardExplanationKeepAliveSeconds` | count | 300 seconds | 0–3600 | Ollama model keep-alive after an AI-10 request |
| `ai.temperature.*` | ratio | 0–0.5 per point (0.2 classification/extraction, up to 0.5 counterarguments) | 0–1 | Sampling randomness per AI point |
| `ai.contextTokens.*` | count | 32768 | 4096–131072 | Working context per AI point; 64K only where a filing needs it |
| `ai.promptVersion.*` | string | latest in repo | versioned prompt files | Prompt pinning; change requires an eval run |
| `ai.promptVersions.ai10` | string | `ai10/v1` | prompt versions present under `prompts/ai10-explain-scorecard/` | Pins the scorecard explanation prompt used for stored AI-10 output |
| `ai.citationRequired` | bool | true | true / false | Evidence requirement for AI claims. Note: displaying an evidence-free claim is an invariant violation (Section 4); this toggle governs citation mechanics in extraction, never permission to show unsupported claims |
| `ai.confidenceFloor.*` | ratio | per point | 0–0.95 | Per-point confidence floors; below the floor, results queue or are dropped |
| `data.refreshCadenceDays.*` | days | per source | 0–30 | Refresh schedule per data source |
| `data.stalenessLimitDays.*` | days | prices 1, positions 7, earnings 7, fundamentals latest filing | 0–30 | Freshness budget per source: maximum allowed age before staleness labels show and cards block |
| `data.priceSource` | enum | `tiingo` | `tiingo`, `stooq`, `manual` | Price provider selection behind the adapter |
| `data.portfolioSource` | enum | `real` locally, `demo` non-locally | `real`, `demo` — constrained | Which dataset is served. Non-local deployments may only select `demo`; any other combination is a validation error |
| `data.backup.enabled` | bool | true | true / false | Automatic local database backups |
| `data.backup.cadence` | enum | `daily` | `daily`, `weekly` | Backup schedule |
| `data.backup.keepCount` | count | 14 | 1–90 | Timestamped backups retained |
| `data.backup.path` | string | `data/backups/` | local path only | Backup location; local only, gitignored, never in the demo |

## 13. Acceptance criteria and test expectations

- **Validation:** an out-of-range value, a wrongly typed value, a bucket
  minimum above its maximum, and bucket targets that cannot sum to 100%
  are each rejected with field-level errors in the UI and the API; nothing
  is partially applied and nothing is silently clamped.
- **Round trip:** export a profile to YAML, edit it, import it, preview,
  apply — lossless. Unknown keys on import are reported, not dropped.
- **Preview:** preview writes nothing (verified by database state before
  and after); it shows score, violation, card, and candidate differences.
- **Apply and rollback:** apply creates a new immutable version plus an
  audit entry with old and new values; rollback restores prior behavior
  exactly; positions are unchanged by either.
- **No dead knobs:** the registry audit test fails if any parameter in
  this document has no consumer or no flip-test. Each parameter's flip-test
  changes only that parameter and observes the documented effect.
- **Seed consistency:** a test parses `keel.config.yaml`, validates it
  against the registry schema, and checks that its defaults match this
  document, including Balanced profile v1 (A1) and `sized_with_funding`
  (A2 revised).
- **Invariants:** tests prove no parameter combination enables trade
  execution, hosted-model access to real positions, evidence-free AI
  claims, or a non-local deployment serving non-demo data; missing or
  ambiguous deployment environment fails closed.
- **Reproducibility:** any snapshot reproduces from its stored inputs,
  profile version, and dataset id and version.
