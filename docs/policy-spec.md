# Bucket policy specification

This document specifies Keel's Phase 1 feature: bucket conformity and
drift. It is self-contained for Paul and for Copilot in VS Code. Background
and architecture live in [trd.md](trd.md); every tunable value named here is
defined in [parameters.md](parameters.md) and seeded in
[`../keel.config.yaml`](../keel.config.yaml).

**All examples use fictional dummy data**: a round $100,000 portfolio (so 1%
equals $1,000) and invented tickers such as ACME and BETA. Nothing here is
financial advice, and no example recommends buying or selling anything.

## 1. Plain-English definitions

- **Bucket:** a labeled group of holdings that share a role in the
  portfolio.
- **Policy:** the ranges Paul chooses in advance for each bucket. Policy is
  intent, written down before prices move.
- **Target:** the bucket weight Paul aims for over time.
- **Band:** the allowed range around the target, from minimum to maximum.
  Inside the band is fine; bands exist so normal market movement does not
  demand constant trading.
- **Cap:** a maximum with no minimum, used where “less is always allowed”
  but “more is not.”
- **Weight:** a bucket's or holding's share of total portfolio value, in
  percent.
- **Percentage point (pp):** the arithmetic difference between two
  percentages. A move from 7% to 9% is +2 pp.
- **Conformity:** how well actual weights match policy, summarized as a
  score from 0 to 100 and explained rule by rule.
- **Drift:** how far a bucket's weight moved, and why — prices, trades,
  income, or reclassification.
- **Headroom:** distance from the current weight to the nearest band edge
  or cap, in pp and dollars.
- **Conformity snapshot:** a saved, dated record of one conformity
  calculation — score, violations, drift, and the exact inputs and policy
  version used — so any past result can be reproduced.
- **Review queue:** holdings Keel could not classify confidently, waiting
  for Paul's judgment instead of being silently filed.
- **Override:** Paul's own classification decision, stored with a reason.
  An override always wins until Paul changes it.

## 2. Buckets

Every position belongs to exactly one bucket, or sits in the review queue as
unclassified. Cash is tracked both on its own and inside diversifiers,
because the cash cushion matters separately from ballast as a whole.

| Bucket id | Meaning | Typical members (fictional types) |
| --- | --- | --- |
| `fits_preference` | Predominantly high-quality AI, technology, and IT companies at a reasonable price: profitable, cash-generative, and trading below the configured trailing P/E ceiling (`classification.fitsPreferenceMaxPe`, currently 25) | A profitable AI-infrastructure or software company trading below 25 times earnings |
| `quality_expensive` | Durable earnings at a rich price: good companies, expensive shares | A dominant software company trading at a high multiple |
| `speculative_tail` | Speculative positions held for possible large future payoffs, not current earnings | A pre-profit company whose value depends on a future breakthrough |
| `diversifiers` | Ballast from outside the AI/tech/IT core: individual companies in other industries (for example shipping, oil and gas, defense, or consumer businesses), diversified ETFs (for example a gold ETF or a single-country equity ETF), and cash and gold-like assets | A shipping company, an oil and gas company, a gold ETF, a country ETF, the money-market fund |
| `cash` (sub-bucket of diversifiers) | Money-market and cash-like holdings: the opportunity and stress cushion | A money-market fund |
| `unclassified` | Not yet judged; must be temporary | A newly bought holding with mixed signals |

Bucket membership is a **role judgment, not a sector rule** (clarified
January 1, 2027). Sector is strong evidence: an AI/tech/IT company with
durable earnings below the P/E ceiling normally fits preference, and a
company from another industry held for ballast normally diversifies. But
a durable non-tech company held primarily for earnings quality can still
be fits-preference or quality-expensive, and a speculative company is
speculative tail whatever its sector. Paul's override always settles the
role.

Two cross-cutting limits sit above the buckets:

- **Single-name cap:** no single company position may exceed 5% of the
  total portfolio. Positions in the same company are aggregated across
  accounts. Cash, gold, exchange-traded funds (ETFs), and mutual funds are
  exempt, because they are not one company's risk. The cap is about
  concentration, not about whether the company is good.
- **Theme cap:** holdings tagged with a theme (initially AI/data-center)
  may not exceed a set share in total, wherever they sit. Theme tags come
  from the security master and are user-editable.

A **minimum meaningful position** rule flags holdings too small to matter,
so the action queue can suggest cleaning them up rather than ignoring them
forever.

## 3. Adopted policy: Balanced profile v1 (decision A1)

Paul adopted the Balanced preset as profile v1 on December 28, 2026, and
tightened the single-name cap from 8% to 5% on December 29, 2026. These
are starting values, not frozen constants and not advice: each is a
parameter (`policy.*` in [parameters.md](parameters.md)), editable with
preview-before-apply. Nothing in this table is hard-coded.

| Rule | Target | Band or cap | Parameter |
| --- | --- | --- | --- |
| Fits-preference bucket | 38% | 30–45% | `policy.fitsPreference.{target,min,max}Pct` |
| Quality-but-expensive bucket | 27% | 20–35% | `policy.qualityExpensive.{target,min,max}Pct` |
| Speculative tail | 7% | cap 10% (no minimum) | `policy.speculativeTail.{target,max}Pct` |
| Diversifiers including cash and gold | 28% | 20–35% | `policy.diversifiers.{target,min,max}Pct` |
| Cash (money market) | 10% | 5–15% | `policy.cash.{target,min,max}Pct` |
| Single-name cap | — | at most 5% per company; cash, gold, ETFs, and mutual funds exempt | `policy.singleNameCapPct` |
| AI/data-center theme cap | — | at most 55% | `policy.themeCapPct.ai_datacenter` |
| Minimum meaningful position | — | flag below 0.5% | `policy.minMeaningfulPositionPct` |
| Unclassified | 0% | 0% tolerated beyond a 7-day grace period | `policy.unclassifiedTolerancePct`, `policy.unclassifiedGraceDays` |

Bucket targets must be mutually consistent: the four bucket targets sum to
100% (38 + 27 + 7 + 28), and validation rejects target sets that cannot sum
to 100%. Cash is a sub-bucket, so its target is not part of that sum.

### Worked example: a fictional $100,000 portfolio

| Bucket | Value | Weight | Policy | Status |
| --- | --- | --- | --- | --- |
| Fits-preference | $40,000 | 40% | target 38%, band 30–45% | In band, above target |
| Quality-but-expensive | $25,000 | 25% | target 27%, band 20–35% | In band, below target |
| Speculative tail | $8,000 | 8% | target 7%, cap 10% | In band, 2 pp ($2,000) of headroom |
| Diversifiers | $27,000 | 27% | target 28%, band 20–35% | In band |
| of which cash | $10,000 | 10% | target 10%, band 5–15% | On target |
| Unclassified | $0 | 0% | 0% beyond 7 days | Clear |

Above target but inside the band is not a violation and demands no action.
If quality-but-expensive rose to 36% ($36,000), it would breach its 35%
maximum by 1 pp: returning to the band edge means trimming about $1,000,
while returning all the way to the 27% target means about $9,000. Keel
reports both distances; which one matters is Paul's policy choice.

Cash gets a band, not just a floor, because both edges matter: below 5%
Keel flags “thin cushion”; above 15% it flags cash drag — money parked
while inflation erodes it.

Single-name example: fictional ACME worth $9,500 in the $100,000 portfolio
is 9.5%, which is $4,500 over the 5% cap, even if ACME is an excellent
company.

## 4. Rules as data

Rules are data, not code. Each rule is a record
`{type, scope, min, max, weight, severity}` derived from the active
configuration profile. Rule types: `bucket_band`, `bucket_cap`, `cash_band`,
`single_name_cap`, `theme_cap`, `unclassified_max`, and
`account_concentration` (for example, preferring speculative names in a
particular account type). The conformity engine is a pure TypeScript
function — `evaluate(positions, classifications, policy)` returns a
snapshot — deterministic, unit-tested with fixture portfolios, and fast
enough (under 100 ms) to re-score on every slider movement in the policy
editor.

## 5. Conformity score

The score is fully explainable. Only distance **outside** a band or beyond
a cap is penalized; being off-target inside the band costs nothing.

```text
penalty(rule) = weight × min(1, distance_outside_band_pp / tolerance_pp)
score         = 100 × (1 − sum of penalties / sum of weights)
```

- **Weight** (`conformity.ruleWeight.*`): how much a rule matters relative
  to the others. Defaults: bands weight 1, caps weight 2, unclassified and account-concentration rules weight 1. The score denominator is the sum of weights for rules actually evaluated; with all nine seeded rules evaluated, the total is 12.
- **Tolerance** (`conformity.tolerancePp.*`): the distance outside the band
  at which the penalty reaches its maximum. Defaults: 5 pp for bands,
  3 pp for caps. The `min(1, …)` term caps each rule's penalty at its
  weight, so one catastrophic breach cannot dominate beyond its share.
- **Deduction curve** (`conformity.deductionCurve`): default `linear`;
  `quadratic` and `step` are available shapes for how penalty grows with
  distance.
- **Severity labels** (`conformity.severityPp.warn` / `.critical`,
  defaults 1 pp and 3 pp) rank violations for display. Color is never the
  only signal; labels and position carry the meaning too.

### Worked example

Fictional portfolio, $100,000. Suppose the speculative tail has drifted to
12% ($12,000) against its 10% cap, and everything else is in band.

- Distance outside the cap: 12 − 10 = 2 pp.
- Tail is a cap: weight 2, tolerance 3 pp.
- Penalty = 2 × min(1, 2/3) ≈ 1.33.
- If the sum of all rule weights in the active profile is 12, the score is
  100 × (1 − 1.33/12) ≈ 88.9. (Note, December 31, 2026: the denominator
  counts only rules actually evaluated. With no theme tags stored and no
  account-concentration rule configured, those two rules are excluded and
  the denominator is 9, so the same 12% tail scores about 85.2. The
  snapshot records which rules were skipped and why.) The dashboard explains the loss in one line:
  “−11.1 points: speculative tail 12.0% vs 10% cap (2.0 pp, about $2,000
  over).”

Unclassified example: a fictional new holding, BETA, worth $600 (0.6%) sits
unclassified past its grace period. The unclassified rule (weight 1,
tolerance 3 pp) gives penalty 1 × (0.6/3) = 0.20; with total weight 12 the
score loses about 1.7 points, explained as “BETA unclassified — awaiting
your judgment.”

Clicking the score always lists every point lost, in pp, dollars, and
named positions. There is no black box.

## 6. Drift attribution

Between two snapshots, each bucket's weight change is decomposed exactly:

```text
change in weight = price effect + trade effect + income effect
                 + classification effect

price effect          = shares at start × (price now − price then) / value now
trade effect          = change in shares × price now / value now
income effect         = dividends reinvested / value now
classification effect = value re-bucketed into or out of the bucket / value now
```

The four effects sum to the total change within 0.01 pp. The UI shows a
waterfall per bucket and names the top contributing positions. This answers
the only drift question that matters: “did I decide this, or did the market
decide it for me?”

Worked example: the fictional speculative tail starts at its 7% target
($7,000 of $100,000). Its holdings rise 38% while everything else is flat.
The tail becomes $9,660, the portfolio $102,660, and the tail's weight
about 9.4%. Paul bought nothing: drift attribution labels the whole +2.4 pp
a price effect, leaving 0.6 pp of headroom under the 10% cap. A trade
effect would mean Paul bought; an income effect means dividends were
reinvested; a classification effect means a holding was moved between
buckets by a rule, the model, or an override.

The default attribution window is `conformity.driftLookbackDays` (30 days);
any two snapshots can be compared. The AI drift explanation (AI-2) receives
only these computed facts, and a number checker verifies every number in
its text against the snapshot before display. If the model is unavailable,
the numbers still show, with an “AI unavailable” note.

## 7. Classification workflow

Classification decides which bucket each position belongs to. Order of
authority, strongest first:

1. **User override.** Paul's decision, stored with a reason, wins until he
   changes it (`classification.overridePersistence`, default
   `until_changed`). Overrides survive re-import and reclassification, and
   become labeled examples for evaluation.
2. **Deterministic rules** (`classification.deterministicRulesFirst`,
   default true). Clear cases are classified in code: money-market fund to
   cash/diversifiers; ETF to diversifiers or a theme bucket per its tags;
   unprofitable under standard accounting (GAAP) with negative free cash
   flow to the speculative tail; profitable, quality tests passed, and
   valuation below its own-history median to fits-preference; quality
   passed at a rich multiple to quality-but-expensive. A low
   price-to-earnings ratio (P/E: dollars paid per $1 of annual earnings)
   alone never classifies a holding, because cheap is only a bargain if
   the earnings persist.
3. **AI-1, the model, for borderline cases only:** mixed signals, a recent
   turn to profitability, data gaps for foreign listings. It returns
   `{bucket, confidence, evidence[], counter_evidence[]}` in a fixed format
   that code validates. Invalid output is rejected, never repaired by
   guessing.
4. **Review queue.** Confidence below
   `classification.autoAcceptConfidence` (default 0.65), or any position no
   rule or model could place, goes to the queue with the model's suggestion
   and evidence attached. Nothing is silently filed. Unclassified weight
   beyond the tolerance and grace period (Section 3) becomes a conformity
   violation, so the queue cannot be ignored forever.

Confidence means strength of evidence for the classification — never a
probability that a stock rises. It must be calibrated: among past
classifications scored near 0.8, roughly 80% should match Paul's labels.
The evaluation plan measures this; uncalibrated confidence is decoration.

Worked example: fictional BETA recently turned profitable but has negative
free cash flow. No deterministic rule fires cleanly, so AI-1 suggests
`speculative_tail` with confidence 0.58 and evidence on both sides. Because
0.58 is below the 0.65 threshold, BETA enters the review queue. Paul
accepts the suggestion with a reason; that override is stored, BETA leaves
the queue, and the decision becomes a labeled evaluation example. Had the
confidence been 0.91, BETA would have been auto-filed with its evidence
attached, still visible and still overridable.

Instrument types matter: operating companies can sit in any equity bucket;
ETFs and money-market funds follow their tags into diversifiers or cash;
foreign listings (ADRs — U.S.-traded certificates representing shares of a
foreign company) may carry data-gap flags. Unknown instruments are flagged
at import, never guessed.

## 8. Changing policy: the yardstick, not the portfolio

Applying a policy change does not trade and does not change holdings. It
changes the yardstick the unchanged holdings are measured against. Keel has
no trade-execution path at all.

Worked timeline, fictional $100,000 portfolio, tail at 9.4% ($9,400):

1. **Edit.** Lower `policy.speculativeTail.maxPct` from 10% to 8% and the
   target from 7% to 6%. Validation passes; nothing is saved.
2. **Preview.** A pure what-if: the tail at 9.4% would breach the new cap
   by 1.4 pp (about $1,400), and the score would fall. Preview writes
   nothing; abandoning the edit costs nothing.
3. **Apply.** A new profile version becomes active, conformity recomputes,
   and the audit log records old value, new value, time, and actor. The
   tail is still 9.4%, so the dashboard correctly shows a breach of the
   new policy, and a trim flag appears in the action queue. In the
   starting `sized_with_funding` mode (decision A2, revised December 29, 2026) the
   resulting “trim card” suggests reducing a position — selling part, not
   all — and includes a suggested dollar amount and named funding source,
   computed or selected by deterministic code.
4. **Trade, only if Paul chooses.** This is the only moment holdings
   change, and it happens at his broker, outside Keel. Selling about
   $1,400 of tail positions brings the tail to the 8% cap; selling nothing
   leaves the flag as a reminder of the gap between intent and holdings.
   Paul does not need to sell before applying; applying first is the
   normal order.
5. **Next import.** A fresh CSV shows the sale; conformity recomputes and
   improves. The loop closes: policy, flag, Paul's trade, import, measured
   again.
6. **Rollback, any time.** Re-activating the prior profile version —
   preview first — restores the 10% cap and the earlier score on the same
   positions. Rollback restores the yardstick; it never trades. History is
   never rewritten.

Rejected edits fail loudly: setting a bucket minimum above its maximum, or
targets that cannot sum to 100%, returns a field-level error. Keel never
silently clamps or swaps values.

Every snapshot records the profile version and dataset provenance that
produced it, so a score from any past date can be reproduced exactly.

## 9. Acceptance criteria and test expectations

Phase 1 policy behavior is done when all of the following hold, each backed
by an automated test using fictional fixtures:

- **Import and classify:** every position in a fixture portfolio is
  classified with evidence or queued for review; zero silent unclassified
  positions; re-importing the same file is a no-op.
- **Bands and caps:** a fixture matching Section 3's worked example scores
  100 with all buckets in band; moving the tail to 12% produces the
  Section 5 penalty and explanation; ACME at 9.5% breaches the single-name
  cap while cash, gold, an ETF, or a mutual fund at 9.5% does not; theme-tagged holdings
  summing past 55% breach the theme cap.
- **Score explainability:** every point lost is listed with rule, distance
  in pp and dollars, and named positions; the score is reproducible from
  stored inputs, profile version, and dataset version.
- **Drift:** price, trade, income, and classification effects sum to the
  total weight change within 0.01 pp on fixture snapshot pairs; top
  contributors are named.
- **Classification:** deterministic rules fire before the model; a
  low-confidence model result queues instead of filing; malformed model
  output is rejected; an override with a reason survives re-import and
  reclassification and wins over rules and model.
- **Policy changes:** editing a band in configuration or the UI changes
  conformity output with no code change; preview writes nothing; apply
  creates a new profile version and audit entry; invalid combinations are
  rejected with field-level errors and nothing is partially applied;
  rollback restores prior behavior exactly; applying never changes
  positions.
- **AI explanation:** every number in AI-2 text matches the snapshot
  (number-checker test); with the model unavailable, the dashboard shows
  deterministic content plus an “AI unavailable” note.
- **Performance and access:** conformity evaluation under 100 ms; dashboard
  first paint under 1 second from the local database; band charts carry
  text equivalents and never rely on color alone.
- **Privacy:** fixtures, tests, and examples contain fictional data only;
  the demo fixture is labeled “Demo data” and runs from a clean clone with
  no local data present.
