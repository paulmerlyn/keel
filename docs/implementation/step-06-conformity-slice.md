# Step 6: Conformity slice (Phase 1)

Status: authorized December 31, 2026, after the first real import was
committed locally (56 positions, three labeled accounts). This step makes
Keel answer its first real question: how well does the stored portfolio
match Paul's policy, rule by rule?

Read first: `docs/policy-spec.md` (the specification this step implements),
`docs/api/openapi.yaml` version 1.2.0 (Conformity and Classifications
endpoints), `docs/data-dictionary.md` (classifications, conformity
snapshots/violations/drift, review queue, overrides tables),
`docs/ai-contracts.md` (AI-2), and `prompts/ai2-explain-drift/v2.md`.

## The honest scoping decision in this step

Keel has no fundamentals data source yet. SEC filings/XBRL ingestion is
Phase 2. Without profitability, cash-flow, and valuation facts, neither a
deterministic rule nor AI-1 can honestly classify an operating company
into fits-preference vs quality-expensive vs speculative tail — the model
would be guessing from its training memory and citing evidence it was
never given. That violates the evidence rule, so this step does **not**
call AI-1.

Instead, classification in Step 6 is:

1. **User override** — always wins, stored with a reason.
2. **Deterministic instrument rules** — only where instrument type alone
   decides: money-market fund → `cash`; bond fund / gold-like ETF →
   `diversifiers`. Instrument type comes from the stored instrument
   record; unknown type is never guessed from the ticker.
3. **Review queue** — everything else starts `unclassified` and queued
   for Paul's judgment. His overrides become the labeled examples AI-1
   will later be evaluated against.

AI-1 classification with real facts is Step 7, after a fundamentals
source decision. AI-2 explanation **is** in this step, because its facts
are computed by Keel itself.

## Scope

1. **Conformity engine** (`src/domain/conformity/`): pure TypeScript
   function `evaluate(positions, classifications, policy)` per
   policy-spec Section 4. Rules as data derived from the active profile:
   bucket bands (fits-preference, quality-expensive, diversifiers),
   speculative-tail cap, cash band, single-name cap (5%, same company
   aggregated across accounts; cash, gold, ETFs, mutual funds exempt),
   theme cap (only when theme tags exist; if no tags are stored, the rule
   is not evaluated and the score denominator excludes it — say so in the
   snapshot, never silently pass it), unclassified maximum with grace
   period, minimum meaningful position (flag only, no score penalty
   unless the registry says otherwise). Score per Section 5: only
   distance outside a band/cap is penalized; weights and tolerances from
   `conformity.ruleWeight.*` / `conformity.tolerancePp.*`; every point
   lost listed with rule, distance in pp and dollars, named positions.
   No hard-coded policy numbers: everything from the parameter registry /
   active profile.
2. **Classification service**: apply override > deterministic instrument
   rule > review queue, in that order, per policy-spec Section 7.
   Persist classifications with method and evidence; queue items with
   reason (`ambiguous_instrument` / `rule_conflict` as applicable; no
   AI reasons until Step 7). Overrides survive re-import and
   reclassification.
3. **Snapshot creation**: import commit now creates a conformity
   snapshot in the same transaction and returns its `snapshotId`
   (filling the field ADR 0007 left nullable); `classificationsQueued`
   lists tickers queued by that import. `POST /conformity/run`
   recomputes from stored inputs and saves a new snapshot;
   `GET /conformity/latest` returns the latest. Drift attribution per
   Section 6 when a comparison snapshot exists; with only one snapshot,
   drift is empty/zero and labeled as first snapshot, never fabricated.
   Every snapshot records profile version and provenance.
4. **Review and override API**: `GET /classifications/review` and
   `POST /classifications/{ticker}/override` exactly as contracted.
   Override stores bucket + reason, recomputes conformity, returns the
   new `snapshotId`. Real override reasons stay local; nothing real goes
   into fixtures, tests, or prompts.
5. **AI-2 explanation**: `explain=true` sends only computed facts to the
   configured fast model (`ai.model.fast`) via local Ollama, prompt
   `ai2/v2`, structured output, thinking disabled — same gateway
   discipline as the eval runner. A deterministic number checker verifies
   every number in the text against the supplied facts before display;
   unverified text is rejected and replaced by template text, never
   repaired. Model unavailable → deterministic content plus
   `aiStatus: unavailable`, a plain-English reason, and a fix hint.
   AI-2 never recommends a trade.
6. **Dashboard** (home page): conformity score with points-lost
   breakdown, bucket weights vs target/band with headroom in pp and
   dollars, violations ranked by severity with named positions, review
   queue count with a path to resolve items (bucket picker + reason),
   as-of date and provenance, demo banner in demo mode. Internal IDs
   (`imp_003`-style) are not headings; at most small muted text. Labels
   must read literally at first glance.
7. **Demo completeness** (closes the Step 4 note): demo seeding creates
   positions and a snapshot from the synthetic fixture, so the demo
   dashboard shows a real conformity result on dummy data. Demo
   classifications come from the fixture, not from Paul's overrides.
8. **Tests**: policy-spec Section 9 acceptance criteria as automated
   tests on fictional fixtures — worked example scores 100; tail at 12%
   produces the Section 5 penalty (≈88.9 with total weight 12); ACME at
   9.5% breaches single-name cap while cash/gold/ETF/mutual fund at 9.5%
   does not; same company split across accounts aggregates; override
   wins and survives re-import; deterministic rules fire before queueing;
   number checker rejects invented numbers; AI unavailable degrades to
   template; drift effects sum within 0.01 pp on fixture pairs; import
   commit returns a non-null `snapshotId`. Synthetic data only.

## Out of scope

- AI-1 classification and any fundamentals/SEC data fetching (Step 7).
- Action queue / recommendation cards, stress tests, watchlist,
  scorecard. In particular: how Keel treats positions already breaching
  the 5% cap (immediate trim candidates vs grandfathering vs soft
  warning) is still Paul's open decision; Step 6 **reports** the breach
  as a violation and does not generate trim cards.
- Settings UI / policy editing / preview-apply-rollback API.
- Theme tagging UI; theme cap evaluates only if tags already exist.
- Committing or pushing before Muse reviews (Paul commits himself).

## Done when

- Dashboard on Paul's real local data shows score, bucket weights vs
  bands, violations with named positions, and the review queue; Paul can
  override a ticker's bucket with a reason and see conformity recompute.
- Demo mode shows the same dashboard on dummy data with the demo banner.
- `GET /conformity/latest`, `POST /conformity/run`,
  `GET /classifications/review`, and the override endpoint match
  OpenAPI 1.2.0; import commit returns a real `snapshotId`.
- AI-2 explanation is number-verified or replaced by template text;
  with Ollama stopped, the dashboard still works and says why.
- Lint, typecheck, tests, build, eval dry-run, and all guardrails pass,
  with pre-commit run on the actually staged set (or an explicit
  "nothing staged" report). Handoff in AGENTS.md format; dummy data only.
