# Keel documentation

Keel is a local-first portfolio steward that keeps your holdings on policy and
tests whether their earnings deserve your trust. The repository one-liner is:
“A rules-based portfolio steward with AI-assisted classification, evaluation, and recommendation features.”

This folder is the living documentation for Keel. It is written to be
self-contained for Paul and for Copilot in VS Code: Copilot sees the
repository, not Paul's conversations with Muse, so every document states its
own context, conventions, reasons, acceptance criteria, and test expectations.
No document may rely on chat history.

**Data rule for every document:** examples use fictional, dummy data only
(for example, a round $100,000 portfolio and invented tickers such as ACME).
Real positions, balances, weights, account labels, and exports never appear
in documentation, fixtures, tests, or screenshots.

## Document index

| Document | Purpose | Status |
| --- | --- | --- |
| [Technical Requirements Document (TRD)](trd.md) | Living Markdown summary of architecture, features, phases, stack, privacy, and workflow. The detailed record is the PDF snapshot at `trd/keel-portfolio-trd.pdf`. | Reviewed by Paul, December 29, 2026 |
| [Bucket policy specification](policy-spec.md) | Bucket definitions, adopted Balanced profile v1 targets, bands and caps, conformity scoring, drift attribution, classification workflow, examples, and acceptance tests. | Reviewed by Paul, December 29, 2026 |
| [Parameter registry](parameters.md) | Every tunable parameter: group, type, default, allowed range, effect, and consumers. Seed values live in [`../keel.config.yaml`](../keel.config.yaml). | Reviewed by Paul, December 29, 2026 |
| [API contract](api/openapi.yaml) | OpenAPI description of implemented endpoints, error shape, and dummy-data examples. “OpenAPI” is a standard machine-readable format for describing a web API. | Revised to 1.4.0 on January 2, 2027; see ADR 0014 |
| [Data dictionary](data-dictionary.md) | Tables and columns, provenance tags (`real` or `demo`), and freshness rules. “Provenance” means where a dataset came from. | Reviewed by Paul, December 29, 2026 |
| [AI contracts](ai-contracts.md) | The nine AI touchpoints (AI-1 through AI-9): inputs, required output format, guardrails, and prompt versions. | Reviewed by Paul, December 29, 2026 |
| [Evaluation plan](evaluation.md) | How model behavior is measured: datasets, metrics, and pass thresholds. An “eval” is a measured test of model behavior against known answers. | Reviewed by Paul, December 29, 2026 |
| [Architecture decision records](adr/README.md) | Short, dated records of major decisions and their reasons. Append-only: a reversal gets a new record, never an edit that hides history. | Reviewed by Paul, December 29, 2026 |
| [Glossary](glossary.md) | Plain-English definitions: bucket, conformity, drift, ballast, and the rest. | Reviewed by Paul, December 29, 2026 |
| [Runbook](runbook.md) | Setup, local and demo modes, model plan, configuration rollback, backup and restore. | Reviewed by Paul, December 29, 2026 |

## Decisions already made (December 28, 2026)

These are settled. Implementation follows them; changing one requires a new
decision record, not a quiet code change.

- **A1 — Policy:** the Balanced preset is adopted as profile v1 (targets,
  bands, and caps in [policy-spec.md](policy-spec.md)). Values remain tunable
  parameters, not hard-coded constants, and none of them is financial advice.
- **A2 — Action queue (revised December 29, 2026):** starts in
  `sized_with_funding` mode. A card flags an issue, includes a suggested
  dollar amount, and names the funding source, computed or selected by
  deterministic code. `flags_only` and `sized` remain available at lower
  assertiveness.
- **A3 — Watchlist (revised December 29, 2026):** discovery uses
  bucket-specific lanes. Fits-preference keeps the best-quality-at-a-price-
  anywhere emphasis; other lanes cover quality-expensive, diversifiers,
  speculative-tail, and optionally cash substitutes. Each lane has its own
  parameterized gates, quota, and enablement. Theme and sector caps still
  guard concentration.
- **A4 — Models:** specific primary and fast models are settled by evaluation
  tests on Paul's Mac, then recorded in configuration. Model names are never
  hard-coded.
- **A5 — Demo:** the dummy-data demo is published as soon as practicable,
  once the Phase 1 slice and the privacy guardrails pass. Dummy data only,
  fail-closed (if safety cannot be confirmed, stop with an error).

Also settled: TypeScript for the product (Phase 1 is TypeScript-only), Python
for the AI/data laboratory from Phase 2, no third language; a persistent
SQLite database file (not in-memory, not a cloud database); no Redis (SQLite
tables with expiry columns do the caching); Ollama is the local model runtime
Keel calls, and LM Studio is an optional learning sandbox with no Keel
dependency; bucket conformity is the first feature.

## Safety invariants (never tunable)

An “invariant” is a rule no setting can switch off.

1. Deterministic code owns the numbers. The AI model interprets, classifies,
   and explains; it never does arithmetic and never trades. There is no
   trade-execution path in the code.
2. Every AI claim carries evidence and a confidence value. A claim without
   evidence is dropped, never displayed.
3. Stale data blocks recommendations. Each dataset has a freshness budget
   (a maximum allowed age); past it, Keel refuses action cards and names the
   stale input.
4. Real portfolio data is never published and never sent to a hosted model.
   Any non-local deployment serves dummy demo data only, enforced
   fail-closed at build time, in the built artifact, and at startup.
5. Anything Paul might tune is a parameter in the registry, previewed before
   it is applied, versioned, and reversible. No hard-coded magic numbers in
   business logic.

## Definition of Ready for Phase 1 coding

All items must pass before Phase 1 code begins.

- [x] Name, hardware, languages, and database confirmed (Keel; MacBook Pro,
      M1 Max, 32 GB; TypeScript product and Python laboratory; SQLite file).
- [x] TRD v2.0 reviewed by Paul on December 28, 2026.
- [x] Bucket bands and caps: Balanced preset adopted as profile v1 (A1).
- [x] Phase 0 documents drafted and reviewed by Paul (December 29, 2026).
- [x] OpenAPI contract frozen for Phase 1 endpoints; error shape agreed
      (December 29, 2026). Step 8 scorecard endpoints were added in revision
      1.4.0; other later-phase endpoints remain planning stubs.
- [x] Data dictionary covers Phase 1 tables.
- [x] A sample Vanguard CSV export has been inspected so the importer
      matches the real file format (December 29, 2026; structure recorded in
      the data dictionary, section 2.6).
- [x] AI-1 and AI-2 contracts defined.
- [x] AI-1/AI-2 evaluation labels defined (December 29, 2026; synthetic
      datasets in `evals/`).
- [x] Candidate models evaluated and winners configured (A4, December 30, 2026:
      fast `qwen3.5:9b`, primary `gemma4:31b`; revised January 1, 2027: fast
      `gemma4:12b`; embedder deferred to Phase 2 retrieval evaluation).
- [x] Parameter registry reviewed by Paul; initial values chosen, including
      `sized_with_funding` action cards (A2, revised), bucket-specific watchlist
      lanes (A3, revised), and the 5% single-name cap.
- [x] Architecture decision records seeded.
- [x] Repository skeleton created (TypeScript first; the Python worker is
      reserved for Phase 2). Reviewed December 30, 2026: Node 26, Next.js shell,
      frozen health endpoint, fail-closed environment check, demo banner, and
      model-free eval dry-run runner; lint, typecheck, tests, build, and eval
      dry-run passed.
- [x] Privacy guardrails implemented and tested before any real import
      (reviewed December 30, 2026): provenance tags, dummy fixture,
      `.gitignore` and pre-commit checks, build-time gate and artifact scan,
      runtime startup assertion.

## Keeping documents current

- A behavior change without its document change does not merge.
- Every reversal of a decision gets a dated decision record with its reason.
- Diagrams are Mermaid source inside Markdown (Mermaid is a text format that
  renders as a diagram), so they diff and review like code. The TRD PDF is a
  snapshot: regenerated, never hand-edited.
- Review checkpoints: (1) TRD, (2) policy sign-off, (3) API freeze,
  (4) demo and documentation audit.

## Acceptance criteria for this documentation set

- Each document is understandable without chat history and defines jargon at
  first use in plain English.
- Each feature specification states what “done” means and which tests must
  pass.
- Every example uses fictional dummy data and says so.
- Cross-references resolve: a reader can start here and reach every Phase 0
  document; status labels distinguish drafted, reviewed, and frozen.
