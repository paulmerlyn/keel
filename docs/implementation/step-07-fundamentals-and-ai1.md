# Step 7 — Fundamentals and AI-1 classification (Phase 1)

Status: prepared December 31, 2026. Phase 1 continues: the TRD defines
Phase 1 as bucket conformity with AI-1 classification and AI-2
explanation, TypeScript-only. Phase 2 begins with the
earnings-durability scorecard, Python worker, embeddings, and
retrieval. Step 7 therefore stays TypeScript-only and does not build
the scorecard.

## Why

Step 6 classification is override, deterministic rule, registry hint,
then review queue. A new operating-company holding always queues
because Keel has no fundamentals: profitability, cash generation, and
valuation facts computed from current data. AI-1 must never classify
from ticker or name memory, and never cite evidence it was not given.
Step 7 supplies the evidence, then wires AI-1 behind the existing
pipeline, evaluated against Paul's own labels.

## Scope

1. **SEC fundamentals fetch (TypeScript).** For a ticker, resolve CIK
   from SEC's public ticker file, fetch companyfacts XBRL JSON from
   data.sec.gov. No API key. Descriptive User-Agent from configuration,
   fair-access rate limiting (well under 10 requests/second), timeout,
   and caching in SQLite with fetched-at timestamp and freshness
   budget from configuration. Cache is auditable data, not Redis.
2. **Deterministic fact computation.** From cached XBRL, compute the
   AI-1 input facts in code: trailing-twelve-month net income,
   operating cash flow, revenue and revenue growth, diluted EPS,
   total debt, cash, and trailing P/E using the latest imported share
   price (price date recorded; stale price flagged, never silently
   reused). Every fact carries an ID, value, unit, period, and source
   filing reference. Missing or ambiguous concepts produce an explicit
   data-gap fact, never a guessed zero. Foreign filers (20-F/40-F)
   and non-SEC instruments degrade to data gaps and review.
3. **AI-1 gateway.** Fast model from configuration via local Ollama,
   prompt ai1/v2 with classification.fitsPreferenceMaxPe injected from
   configuration, structured output enforced, thinking disabled,
   temperature and seed from configuration. Validate output against
   the AI-1 contract: schema, bucket enum, every cited fact ID exists,
   no numbers in evidence text that are not supplied facts. Invalid
   output is rejected, regenerated once, then queued for review with
   the failure recorded. AI unavailable degrades to the queue with a
   plain-English reason and fix hint.
4. **Pipeline placement.** Override wins first, then deterministic
   rule, then registry hint, then AI-1, then queue. Deterministic
   review forcing regardless of model confidence: data gaps, stale
   fundamentals or price, P/E within a configured margin of the
   ceiling, negative or distorted earnings, foreign filer, or
   confidence below classification.autoAcceptConfidence. Auto-accepted
   AI-1 results store method ai, model, prompt version, confidence,
   and cited fact IDs.
5. **Evaluation against Paul's labels.** A local-only eval mode runs
   AI-1 over holdings Paul has labeled and reports agreement by
   bucket, without changing any stored classification and without
   writing real tickers, labels, or results into the repo, fixtures,
   or committed reports. Report goes to a gitignored local path.
   Disagreements are listed for Paul's judgment; his labels are ground
   truth, and a disagreement is a prompt, fact, or policy question,
   never an automatic label change.
6. **Review page.** Queued items show the AI-1 suggestion, confidence,
   cited facts with values and periods, counter-evidence, and why
   review was forced, above the existing one-click bucket buttons.
7. **Tests.** Synthetic XBRL fixtures only. Cover fact computation
   (TTM assembly, missing concepts, negative earnings), P/E from
   imported price, stale-data forcing, schema rejection, invented
   fact-ID rejection, AI-unavailable degradation, override precedence,
   and eval mode writing nothing to the repo.

## Out of scope

Earnings-durability scorecard, filing-text extraction, embeddings or
retrieval, Python worker, watchlist screening, action queue, theme
tagging, settings UI, contract changes beyond declaring fields this
step actually returns (report shape first, as with skippedRules),
committing or pushing.

## Acceptance

- A new operating-company holding with fresh SEC data is classified
  by AI-1 with cited facts, or queued with the suggestion and the
  reason review was forced. Zero silent guesses.
- No AI-1 call is made without computed facts; no cited fact ID is
  invented; no number appears that code did not compute.
- Paul's overrides still win everywhere, including over AI-1.
- Eval mode reports agreement against Paul's labels locally and
  leaves stored classifications untouched.
- Demo mode uses synthetic fundamentals only and never calls SEC.
- Full suite, lint, typecheck, build, eval:dry-run, and guardrails
  pass. Dummy data only in code, fixtures, tests, and handoff.
