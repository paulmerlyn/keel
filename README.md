# Keel

A rules-based portfolio steward with AI-assisted classification, evaluation, and recommendation features.

Keel helps Paul keep a portfolio on policy: it checks holdings against chosen
bucket bands and caps, explains drift in percentage points and dollars, tests
whether company earnings look durable, runs stress tests, prepares decision
cards with evidence and counterarguments, and screens bucket-specific watchlist lanes for candidates that fit each
bucket’s role.

Keel is decision support, not financial advice. It never places trades.

## Status

**Phase 0 documentation reviewed by Paul on December 29, 2026.** The
repository skeleton and model-free eval dry-run runner are authorized
Definition of Ready deliverables. Phase 1 feature coding has not started, and
the full gate has not passed. Remaining gate items are tracked in
`docs/README.md`; other commands, setup steps, and screens described in the
runbook remain planned behavior until implemented.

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

## Privacy guardrail commands

The following local checks implement the defense-in-depth guardrails and may
be run before a build or commit:

```sh
npm run guardrails:check
npm run guardrails:scan -- .next
npm run guardrails:precommit
```

`guardrails:check` refuses missing, invalid, or non-local/real configuration.
`guardrails:scan` fails on synthetic-canary hits for non-demo dataset IDs,
account-number-like patterns, export filenames, or secret-like strings.
`guardrails:precommit` rejects staged protected local-data paths and
secret-like patterns; it does not install a Git hook automatically.

These checks do not publish or deploy the demo. The privacy guardrail item is
implemented and tested but remains for Paul and Muse review; it is not a
finished Definition of Ready gate by itself.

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

## Repository skeleton commands

The skeleton uses Node 26 and npm. From the repository root, install the
lockfile dependencies, copy the dummy-safe environment example, and start the
development server:

```sh
nvm use
npm ci
cp .env.example .env
npm run dev
```

The implemented checks are `npm run lint`, `npm run typecheck`, `npm test`,
`npm run build`, and `npm run eval:dry-run`. The eval command validates the
committed synthetic AI-1 and AI-2 datasets only; it does not call a model.
Configuration supports local/demo, local/real, and non-local/demo, but no
portfolio or real-data path exists in this skeleton. The health endpoint is
`/api/v1/health` and returns no portfolio data.

## Configuration and database foundation

Step 4 provides the parameter registry, validated seed-config loading, and a
persistent local SQLite migration foundation. It does not provide CSV import,
conformity scoring, or portfolio UI behavior.

```sh
npm run db:migrate
npm run db:seed
```

`db:migrate` applies numbered migrations to `data/keel.db`. `db:seed` loads the
local `.env` configuration and seeds profile v1 into the active database; demo
configuration uses `data/keel-demo.db` and synthetic fixture provenance.
Both database files and local backups remain gitignored.

## CSV import with preview

Step 5 adds a Vanguard positions CSV importer: a pure parser, a preview-then-
commit flow, the frozen `/api/v1/imports` endpoints, and a minimal import page
at `/import`. Conformity scoring and the dashboard are Step 6.

The export holds two tables in one file. Keel imports positions only and stops
at the transaction-history header, reporting that history was present but
ignored. The positions table carries no as-of date and no account label or
type, so the preview asks for both and the commit refuses rather than guessing.
Account numbers are hashed with a local salt; raw numbers are never stored,
logged, or returned. The preview shows each account masked to its last four
characters (for example `••••1234`) so you can recognize which account you are
labeling; the masked value is never stored or logged.

Demo mode imports only the synthetic fixture `fixtures/demo/demo-positions.csv`.
A real import requires `KEEL_DEPLOYMENT=local`, `KEEL_DATA_SOURCE=real`, and a
local `KEEL_ACCOUNT_SALT` and `KEEL_DATASET_ID`. Imports are refused in a
non-local deployment.

## Conformity slice

Step 6 makes Keel answer its first real question: how well does the stored
portfolio match the policy, rule by rule. The home page shows the conformity
score, bucket weights against their bands, violations ranked by severity with
named positions, and the review queue count.

Classification is override > deterministic instrument rule > review queue.
There are no AI-1 calls and no fundamentals fetching yet: without profitability
and valuation facts, a model would be guessing. Money-market funds classify as
cash and bond funds as diversifiers; everything else starts unclassified and
waits for your decision.

The conformity engine is a pure function. Every threshold, weight, and
tolerance comes from the active profile, never from code. The theme cap is
evaluated only when theme tags exist; when none are stored it is excluded from
the score denominator and the snapshot says so.

Import commit creates a conformity snapshot in the same transaction and returns
its `snapshotId`. `POST /api/v1/conformity/run` recomputes from stored inputs;
`GET /api/v1/conformity/latest?explain=true` adds an AI-2 explanation whose
numbers are checked against the computed facts before display. Unverified text
is replaced by template text, and a stopped Ollama degrades to the template
with a plain-English reason.

## License

No license has been chosen yet. Do not assume the code or documentation may be
reused until Paul records that decision.
