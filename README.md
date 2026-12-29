# Keel

A rules-based portfolio steward with AI-assisted classification, evaluation, and recommendation features.

Keel helps Paul keep a portfolio on policy: it checks holdings against chosen
bucket bands and caps, explains drift in percentage points and dollars, tests
whether company earnings look durable, runs stress tests, prepares decision
cards with evidence and counterarguments, and screens bucket-specific watchlist lanes for candidates that fit each
bucket’s role.

Keel is decision support, not financial advice. It never places trades.

## Status

**Phase 0 documentation reviewed by Paul on December 29, 2026.** Phase 1
coding has not started. The remaining Definition of Ready items are tracked
in `docs/README.md`. Commands, setup steps, and screens described in the runbook are
planned behavior until the implementation exists.

## Principles

- **Deterministic code owns numbers; AI owns interpretation.** Ordinary code
  computes weights, scores, drift, ratios, and stress impacts. The model
  classifies borderline cases, extracts cited claims, translates scenarios,
  explains computed facts, and argues the countercase.
- **Evidence or it does not ship.** AI output must match its schema, cite its
  sources, show confidence and data gaps, and pass number checking.
- **Local-first privacy.** The real portfolio stays on Paul's computer. The
  public demo uses invented dummy data only.
- **Everything tunable is configuration.** Bucket weights, caps, thresholds,
  assertiveness, watchlist constraints, model settings, and freshness budgets
  belong in the parameter registry, with preview, audit, and rollback.
- **Honest gaps beat invented precision.** "Insufficient filing data," stale-data
  blocks, and review queues are correct outcomes.
- **Sized, funded recommendations.** Action cards flag issues with evidence,
  include a suggested dollar amount, and name the funding source, computed or
  selected by deterministic code. Assertiveness is configurable down to
  flags-only.

## Planned stack

- **TypeScript** for the product: React/Next.js interface and API, domain logic,
  configuration, model orchestration, typed SQLite access, and Phase 1 CSV
  import.
- **Python from Phase 2** for the AI/data lab: SEC EDGAR and XBRL ingestion,
  embeddings and retrieval, screening, evaluations, and notebooks.
- **SQLite** as a persistent local file with write-ahead logging, migrations,
  and local backups. No Redis; caches are SQLite tables with expiry columns.
- **Ollama** as the local model runtime. Specific models are chosen by
  evaluations and recorded in configuration. LM Studio is optional for learning
  and is not a Keel dependency.
- **Manual CSV import** for positions. No brokerage credentials, no account
  aggregator, and no trade-execution path.

Phase 1 is planned as a TypeScript-only slice: guardrails and configuration
first, then CSV import, classification, and the bucket-conformity dashboard.
The dummy demo is published as soon as practicable after that slice and the
guardrails pass.

## Privacy and the demo

Real positions, balances, share counts, account details, exports, snapshots, and
backups are never published, committed, or sent to hosted models. Every dataset
carries provenance: `source: "real" | "demo"` plus a dataset identifier and
version.

The public demo serves only a committed synthetic dummy portfolio with invented
round numbers and a persistent "Demo data" banner. Non-local deployments with
non-demo data must fail closed at build time, in artifact scanning, and at
startup. Tests, fixtures, prompts, screenshots, and examples use dummy data only.

## Documentation

Start with the [documentation index](docs/README.md), which links the full
Phase 0 set and tracks the Definition of Ready for Phase 1 coding.

- [Living TRD](docs/trd.md) and [TRD PDF snapshot](docs/trd/keel-portfolio-trd.pdf)
- [Bucket policy specification](docs/policy-spec.md)
- [Parameter registry](docs/parameters.md) and [`keel.config.yaml`](keel.config.yaml)
- [API contract](docs/api/openapi.yaml)
- [Data dictionary](docs/data-dictionary.md)
- [AI contracts](docs/ai-contracts.md) and [versioned prompts](prompts/README.md)
- [Evaluation plan](docs/evaluation.md)
- [Architecture decision records](docs/adr/README.md)
- [Glossary](docs/glossary.md)
- [Runbook](docs/runbook.md)
- [AGENTS.md](AGENTS.md) and [Copilot instructions](.github/muse-instructions.md)

## Working agreement

Paul owns decisions and final review and does the development in VS Code with
Copilot assisting implementation. Muse provides strategy, documentation,
evaluation design, and code-base review. The repository documents are the
shared record, so they are written to be self-contained and Copilot-shareable,
with dummy data only.

## License

No license has been chosen yet. Do not assume the code or documentation may be
reused until Paul records that decision.
