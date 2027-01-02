# Keel — Technical Requirements Document (living summary)

A local-first portfolio steward that keeps your holdings on policy and tests
whether their earnings deserve your trust.

This is the living Markdown summary of the Keel TRD. The detailed record —
full rationale, worked examples, API payloads, and appendices — is the PDF
snapshot at [`trd/keel-portfolio-trd.pdf`](trd/keel-portfolio-trd.pdf)
(version 2.0, December 28, 2026, reviewed by Paul the same day). Where this
summary and the PDF disagree, treat the disagreement as a defect to resolve
in a decision record; do not silently pick one.

Companion documents: [documentation index](README.md),
[bucket policy specification](policy-spec.md),
[parameter registry](parameters.md) and [`../keel.config.yaml`](../keel.config.yaml),
[API contract](api/openapi.yaml), [data dictionary](data-dictionary.md),
[AI contracts](ai-contracts.md), [evaluation plan](evaluation.md),
[decision records](adr/README.md), [glossary](glossary.md),
[runbook](runbook.md).

All examples in Keel documentation use fictional dummy data only. Real
positions, balances, weights, and account labels never appear here.

## 1. What Keel is

Keel is a single-user, local-first web application. “Local-first” means the
real portfolio lives and is processed on Paul's own laptop; the cloud is used
only for a public demo running on invented dummy data. Holdings arrive by
CSV import (comma-separated values, the plain-text spreadsheet format). Keel
holds no brokerage credentials and cannot trade.

Keel answers five questions, in build order:

| # | Feature | Question | AI's distinct role | Phase |
| --- | --- | --- | --- | --- |
| 1 | Bucket conformity and drift | Is my allocation still the one I intended? | Classify borderline holdings; explain drift | 1 (MVP) |
| 2 | Earnings-durability scorecard | Are the earnings behind a low price durable? | Extract guidance, one-off items, and risks from filings, with citations | 2 |
| 3 | Stress-test studio | What breaks, and by how much? | Turn a scenario sentence into an editable shock table; challenge assumptions | 3 |
| 4 | Action queue | What deserves a decision this week? | Draft decision cards and counterarguments; learn preferences | 4 |
| 5 | Watchlist discovery | What candidates fit each bucket’s role? | Explain lane and portfolio-gap fit; write the bear case and entry triggers | 5 |

A “bucket” is a labeled group of holdings that share a role. “Conformity” is
how well each bucket's share of the portfolio matches the ranges Paul chose
in advance. “Drift” is how far, and why, a bucket moved. Phase 1 must be
genuinely usable on its own — import, classify, set policy, see conformity
and drift — before any Phase 2 code is written.

Explicit non-goals: price prediction, a news-sentiment firehose, automatic
trading, and false-precision valuations.

## 2. Core design principle

**Deterministic code owns the numbers; AI owns interpretation.**
“Deterministic” means the same inputs always produce the same outputs, as
ordinary code does. Scores, weights, drift, and stress impacts are computed
in TypeScript (and, from Phase 2, ratios in Python). The AI model classifies
borderline holdings, extracts claims from filings, designs scenarios, and
explains results in words. It never does arithmetic, never executes trades,
and every claim it makes carries evidence and a confidence value. Output
that does not match its required format (its “schema”: field names, types,
allowed values) is rejected, never repaired by guessing.

The nine places Keel calls a model are labeled AI-1 through AI-9: AI-1
classify borderline holdings; AI-2 explain drift; AI-3 extract filing claims
with citations; AI-4 translate scenarios into shock tables; AI-5 challenge
stress assumptions; AI-6 draft action cards and counterarguments; AI-7 spot
preference inconsistencies; AI-8 watchlist briefs and bear cases; AI-9
embeddings for filing search. An “embedding” converts text into numbers
positioned by meaning, so similar passages sit near each other and can be
found by search. Full contracts live in [ai-contracts.md](ai-contracts.md).

## 3. Decisions (December 28, 2026)

- **A1:** Balanced preset adopted as policy profile v1. See
  [policy-spec.md](policy-spec.md). Values stay tunable; none is advice.
- **A2 (revised December 29, 2026):** Action queue starts in
  `sized_with_funding` mode: each recommendation card flags the issue,
  includes a suggested dollar amount, and names the funding source, all
  computed or selected by deterministic code. `flags_only` and `sized`
  remain lower-assertiveness options.
- **A3 (revised December 29, 2026):** Watchlist discovery uses
  bucket-specific lanes rather than only hunting quality at a price. The
  fits-preference lane keeps the original best-quality-at-a-price-anywhere
  emphasis; separate lanes cover quality-expensive names approaching an
  entry price, diversifiers, speculative-tail candidates, and optionally
  cash substitutes. Lane gates, quotas, and enablement are parameters.
  Starting lane values in the registry/config are proposals for Paul’s
  review, not settled defaults.
- **A4:** Specific primary and fast models are settled by evaluation tests
  on Paul's Mac (M1 Max, 32 GB), then set in configuration.
- **A5:** The dummy demo is published as soon as practicable, once the
  Phase 1 slice and privacy guardrails pass.
- **A6 (clarified January 1, 2027):** The fits-preference bucket is
  predominantly high-quality AI, technology, and IT companies trading
  below the configured trailing P/E ceiling
  (`classification.fitsPreferenceMaxPe`, currently 25). The diversifiers
  bucket is ballast from outside that core: individual companies in
  other industries (for example shipping or oil and gas) plus
  diversified ETFs (for example gold or single-country equity ETFs),
  cash, and gold-like assets. Membership is a role judgment, not a
  sector rule: sector is evidence, a durable non-tech compounder can
  still be fits-preference or quality-expensive, and speculative stays
  speculative in any sector. See [policy-spec.md](policy-spec.md)
  Section 2.

Also settled: no Redis; LM Studio is an optional learning sandbox, not part
of Keel's runtime; Paul and Copilot implement in VS Code while Muse
provides strategy, documentation, and code-base review (Section 8).

## 4. Architecture

```mermaid
flowchart LR
    subgraph Browser["Paul's browser (local)"]
        UI["Dashboard and policy UI"]
    end
    subgraph Web["Next.js app — TypeScript (Phase 1)"]
        API["API routes /api/v1"]
        Engines["Conformity and stress engines<br/>(deterministic)"]
        Config["Configuration registry,<br/>profiles, preview, audit"]
        Gateway["AI gateway (AI-1 to AI-9)<br/>schema, evidence, number checks"]
    end
    subgraph Worker["Python worker — FastAPI (Phase 2)"]
        Ingest["Filing ingestion and XBRL ratios"]
        Embed["Embedding pipeline"]
        Evals["Evaluation harness"]
    end
    subgraph Local["Local state (gitignored)"]
        DB[("SQLite file<br/>data/keel.db")]
        Cache["File cache: raw filings, CSVs"]
        Ollama["Ollama local models"]
    end
    Demo["Public demo (non-local)<br/>dummy fixture only, Demo data banner"]
    UI --> API
    API --> Engines
    API --> Config
    API --> Gateway
    Gateway --> Ollama
    Engines --> DB
    Config --> DB
    API --> Cache
    Worker -.-> DB
    Worker -.-> Ollama
    Demo -. "same build, demo dataset only" .-> API
```

Rules the diagram encodes:

- The AI gateway is the only path to a model. It validates output format,
  checks evidence and citations, verifies every number in model-written text
  against computed values, and logs every call.
- All portfolio reads go through one data-source interface. Every dataset
  carries provenance — `source: "real"` or `source: "demo"`, plus a dataset
  id and version — recorded on every output, so any screen traces to the
  exact dataset that produced it.
- The Python worker is Phase 2. Phase 1 runs with no Python process.

### Import sequence (Phase 1)

```mermaid
sequenceDiagram
    actor Paul
    participant UI as Browser UI
    participant API as Next.js API (TypeScript)
    participant Import as Import module
    participant AI as Ollama (AI-1)
    participant DB as SQLite file
    Paul->>UI: Choose CSV export file
    UI->>API: POST /imports (CSV file)
    API->>Import: Parse, normalize, diff vs last import
    Import-->>API: Preview: new / changed / closed
    API-->>UI: Show preview diff (nothing saved)
    Paul->>UI: Confirm commit
    UI->>API: Confirm
    API->>AI: Classify borderline holdings only
    AI-->>API: Bucket + confidence + evidence, or review queue
    API->>DB: Store positions, classifications, snapshot
    DB-->>API: Stored conformity snapshot id
    API-->>UI: Dashboard: score, violations, drift
```

Clear cases are classified by deterministic rules first; only borderline
holdings go to the model. Low-confidence results join a review queue instead
of being silently filed. Re-importing the same file is a no-op (detected by
file hash — a fingerprint of the file contents).

### Conformity explanation sequence (AI-2)

```mermaid
sequenceDiagram
    actor Paul
    participant UI as Browser UI
    participant API as Next.js API (TypeScript)
    participant Engine as Conformity engine
    participant AI as Ollama (AI-2)
    participant Check as Number checker
    Paul->>UI: Open conformity dashboard
    UI->>API: GET conformity snapshot
    API->>Engine: evaluate(positions, classifications, policy)
    Engine-->>API: Score, violations, drift (computed facts)
    API->>AI: Explain these computed facts in words
    AI-->>API: Explanation text with evidence
    API->>Check: Verify every number against the snapshot
    alt All numbers match
        Check-->>API: Verified
        API-->>UI: Score, violations, verified explanation
    else Mismatch or model unavailable
        Check-->>API: Reject explanation
        API-->>UI: Score and violations, plus "AI unavailable" note
    end
```

The dashboard never waits on the model and never shows invented text. If
the local model is unavailable — Ollama not started or crashed, model not
downloaded or still loading, out of memory, wrong configured name, Mac
asleep — Keel shows the deterministic content with a plain-language reason
and a fix hint.

## 5. Stack

| Layer | Choice | Why |
| --- | --- | --- |
| Web app | Next.js (App Router), TypeScript, Tailwind | Paul's strongest language; the same build serves the dummy demo |
| Validation | Zod in TypeScript; Pydantic in Python from Phase 2; shared JSON Schema | One contract both languages enforce |
| Languages | TypeScript product (about 80%), Python AI/data laboratory (about 20%), no third language | TypeScript proves AI product building; Python carries ingestion, embeddings, screening, and evals. Phase 1 is TypeScript-only |
| Database | Persistent SQLite file (`data/keel.db`), WAL mode, migrations from day one, automatic timestamped local backups; sqlite-vec for filing embeddings | Small, single-user, relational, local-first, zero operations. SQLite is not inherently in-memory; Keel never uses `:memory:` for real data. Postgres is a deferred upgrade path; Mongo is ruled out; a cloud database for real data is a safety violation, not a setting |
| Caching | SQLite tables with fetched-at times and TTL (time to live) columns; **no Redis** | Keel's cached prices, filings, and embeddings are auditable records that must survive restart. Redis would add a server process and reintroduce ephemerality for speed Keel does not need |
| Models | Ollama local runtime behind a provider abstraction; model per AI point set in configuration | Scriptable, reproducible, swappable by settings plus an eval run. LM Studio is an optional graphical sandbox for learning and auditioning models; Keel has no dependency on it, and the two keep separate model stores |
| Model classes | Primary reasoning/extraction: 27B–31B class at Q4 compression; fast model: 9B–12B class; small embedding model | “B” means billions of parameters (the model's learned numbers). A “model class” is a size tier, not a specific product; the specific models are chosen by evals (A4). One large model resident at a time on 32 GB |
| Charts | Recharts or visx | Bucket bands, drift waterfall, shock bars; text equivalents always provided |

Units convention: percentages are percentage points (38.5 means 38.5%);
money is integer cents in storage and dollars in the UI; durations carry
their unit in the parameter name. Rounding happens only for display.

## 6. Configuration

Anything Paul might tune is a parameter: bucket weights, recommendation
assertiveness, watchlist constraints, scorecard thresholds, model choices,
data freshness. One registry ([parameters.md](parameters.md)) defines name,
group, type, default, allowed range, effect, and consumers; the settings UI
and validation are generated from it. [`../keel.config.yaml`](../keel.config.yaml)
is the human-readable seed and export format; versioned profiles in SQLite
are the live source of truth. Precedence: active profile, then the YAML
seed, then registry defaults. Environment variables carry deployment
concerns only, never tuning parameters.

Every edit is previewed against the latest snapshot before it is applied;
preview writes nothing. Applying creates a new immutable profile version,
recomputes conformity, and writes an audit entry, atomically. Rollback
re-activates a prior version through the same preview flow. Applying a
policy change changes the yardstick, never the holdings: Keel does not
trade. Invalid values are rejected with field-level errors, never silently
clamped. Every parameter must be wired to behavior and covered by a test
that flips it — no dead knobs.

## 7. Privacy and the demo guardrail

Real data — positions, shares, balances, account types, exports, snapshots —
is never published non-locally and never sent to a hosted model. This is a
non-tunable invariant. The public demo runs only on an invented dummy
fixture with round numbers and a persistent “Demo data” banner, published
as soon as practicable once the checks below pass (A5). Localhost is the
primary target; the checks are day-one work, in place before the first real
import, never retrofitted.

Defense in depth — no single check is trusted:

1. **Build-time gate:** the build fails if a non-local deployment is
   configured with a non-demo data source. Missing or ambiguous deployment
   environment fails closed.
2. **Artifact scan:** build output is scanned for real-data fingerprints
   and secrets; any hit fails the build.
3. **Runtime assertion:** startup refuses to run on non-local plus non-demo
   provenance, with an error naming both values.
4. **Repository hygiene:** exports, database, snapshots, and real evaluation
   sets are gitignored; pre-commit checks reject real-data paths. Tests,
   fixtures, screenshots, and docs use synthetic data only.
5. **Configuration safety:** choosing the data source is configuration;
   “non-local means demo” is not, and the invalid combination is a
   validation error covered by tests.

Other controls: CSV import only, so no brokerage credentials exist to
steal; API keys live in a gitignored local env file; filing text is treated
as untrusted input; stale data blocks action cards; local backups stay
local. Keel is decision support, not financial advice, and says so in the
product.

## 8. Workflow: Paul, Copilot, and Muse

| Role | Owns | Does not own |
| --- | --- | --- |
| Paul | All decisions; the code; trades at his broker, outside Keel; final review | — |
| Copilot (in VS Code) | Implementation help inside the editor: boilerplate, tests, refactors, explaining code in place | Architecture decisions; policy values |
| Muse | Strategy, this documentation, reviewing the evolving code base against it, evaluation design | Day-to-day in-editor implementation; silent changes to decided questions |

Copilot sees the repository, not Paul's conversations with Muse.
Therefore every document is self-contained Markdown stating its context,
conventions, and reasons; every feature specification carries acceptance
criteria and test expectations; and no real portfolio data appears in any
document, fixture, or example. Work proceeds one guided step at a time:
what and why, the task to give Copilot, and what “done” looks like. Muse
reviews at checkpoints against this TRD. Decisions are recorded as they are
made, so neither Paul nor Copilot re-derives them later.

## 9. Acceptance criteria and test expectations

Phase 1 is done when Paul can import a fresh CSV export, see the score and
violations, resolve the review queue, and answer “what drifted, why, and by
how many dollars?” without a spreadsheet. Concretely:

- CSV imports for all accounts with diff preview; re-import is a no-op;
  Phase 1 runs with no Python process.
- Every position is classified with evidence or queued for review; zero
  silent unclassified positions.
- Configuration is live: registry, profiles, settings UI, YAML
  import/export, presets. Changing bucket weights changes conformity output
  with no code change; preview precedes apply; invalid values are rejected
  with field-level errors and nothing is partially applied; rollback
  restores the prior profile; the audit log records who, what, when, old,
  and new.
- Every registry parameter is wired to behavior (registry audit test).
- Conformity is explainable to the point; violations are ranked in
  percentage points and dollars; drift effects sum to the total change;
  every number in AI-written text is verified; the model-unavailable path
  works and is tested.
- Overrides are remembered with reasons and survive re-import.
- The dummy fixture is labeled, contains no real data, and runs end to end
  from a clean clone with no local data and no database credentials.
- Guardrail tests pass before the first real import: build and runtime
  refuse non-local plus real data, a planted canary trips the artifact
  scan, the demo shows its banner, and a local real-data run is unaffected.
- Data persists across restart; migrations run cleanly; a backup/restore
  drill restores a timestamped copy.
- Documentation is updated in the same change as behavior; the decision log
  is current; the runbook is verified.

Evaluation bars (detail in [evaluation.md](evaluation.md)): classification
agreement at least 90% against Paul's labels with every disagreement
inspected; at least 95% of extracted claims supported by their citations;
100% of numbers in generated narratives verified or the text rejected;
no suggestion flip-flops without new evidence. Prompt or model changes
require an eval run; regressions block the change.
