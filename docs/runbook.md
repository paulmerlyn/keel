# Runbook

Operational notes for running, checking, backing up, and publishing Keel.

**Status: repository skeleton only.** The Next.js shell, environment check,
portfolio-free health endpoint, demo banner, and model-free eval dry-run runner
are implemented. The full Definition of Ready gate has not passed, and Phase 1
feature coding has not started. Commands, scripts, environment variables, and
screens below remain planned unless explicitly marked implemented. Update this
runbook as planned behavior becomes real.

## Safety rules that always apply

- Real portfolio data stays local. Non-local deployments serve dummy demo data
  only. See ADR 0001.
- If deployment mode, data source, or provenance is missing or ambiguous, stop.
  Keel fails closed.
- Keel has no brokerage credentials and no trade-execution path. See ADR 0004.
- Deterministic code owns numbers. If AI is unavailable, show computed content
  and an "AI unavailable" reason; never invent text. See ADR 0005.
- Never paste real positions, balances, exports, screenshots, database files, or
  logs containing real values into issues, prompts, commits, or chat.

## Modes

### Local mode — planned

Purpose: Paul's private use with the real portfolio on his own computer.

Planned properties:

- Deployment setting identifies the run as local.
- Portfolio source is `real`, with provenance on every import and snapshot.
- SQLite database, raw imports, snapshots, backups, and real-data evaluation
  sets stay in gitignored local paths.
- Ollama runs locally for real-data AI work.
- Outbound reads, when implemented, are limited to approved public or
  market-data sources and must not send position-level data.
- The user interface shows data freshness and provenance. It does not show the
  demo banner, because it is not the demo.

### Demo mode — planned

Purpose: a public, read-only demonstration using invented dummy data.

Planned properties:

- Deployment setting identifies the run as non-local/demo.
- Portfolio source is `demo`, from the committed synthetic fixture or a bundled
  read-only dummy database.
- Every screen shows a persistent "Demo data" banner.
- No real database connection, real import path, or real-data credential exists
  in the demo deployment.
- Hosted models, if used, receive dummy data only.
- The demo refuses to start if provenance is not demo.

### Unknown mode

Unknown is not a third mode. If Keel cannot prove whether a run is local-real or
non-local-demo, it must refuse to serve portfolio data and explain which setting
is missing or contradictory.

## Guardrails: fail-closed checklist

Before the first real import, and before every demo publish, these planned
checks must exist and pass:

- [ ] Build gate: non-local deployment plus non-demo source fails the build,
      including missing or ambiguous deployment environment.
- [ ] Artifact scan: build output contains no real-data fingerprints, account
      labels, export filenames, non-demo dataset identifiers, or secrets.
- [ ] Runtime assertion: non-local plus non-demo provenance refuses to start
      with an error naming both values.
- [ ] Demo banner: the dummy demo starts, serves only the dummy fixture, and
      shows "Demo data" on every screen.
- [ ] Local unaffected: a local run can still use local real data after the
      guardrails are enabled.
- [ ] Repository hygiene: real imports, database files, backups, snapshots,
      environment files, model files, and real-data eval sets are gitignored;
      pre-commit checks reject real-data paths and fingerprints.
- [ ] Provider refusal: hosted-model calls carrying real position data are
      refused before any network request.

If any check cannot run, treat that as a failed check. Do not publish around it.

## Implemented skeleton setup and checks

The repository skeleton requires Node 26 and npm. From the repository root:

```sh
nvm use
npm ci
cp .env.example .env
npm run dev
```

The example environment selects `local` deployment with `demo` data. Missing
or invalid `KEEL_DEPLOYMENT` or `KEEL_DATA_SOURCE` values are rejected, as is
`non_local` with `real`. `local` with `real` is accepted as configuration, but
this skeleton contains no real-data code path. The health endpoint returns
HTTP 503 with the frozen error envelope when configuration is invalid.

Run the available deterministic checks with:

```sh
npm run lint
npm run typecheck
npm test
npm run build
npm run eval:dry-run
npm run guardrails:check
npm run guardrails:scan -- .next
npm run guardrails:precommit
```

The deployment check is the build-time gate. The artifact scan checks the
built output; run it after `npm run build`. The pre-commit script inspects
staged files only. It does not install hooks and must be wired explicitly if
Paul wants an automatic commit check. All guardrail scripts are synthetic/demo
only and fail closed.

## Planned local and demo setup

The following steps are planned for later implementation and are not available
in this repository skeleton.

### Planned local setup

1. Install the documented Node and package-manager versions.
2. Install dependencies from the lockfile.
3. Copy the example environment file to a local gitignored environment file and
   fill in only approved read-only keys.
4. Create local data directories for the SQLite database, imports, snapshots,
   and backups.
5. Run database migrations against an empty local database.
6. Seed or import the configuration profile.
7. Start Ollama, confirm the configured models are installed, and run the model
   smoke check.
8. Start Keel locally and confirm provenance, freshness display, and AI status.
9. Import a dummy CSV first. Import real data only after guardrail tests pass.

Planned command names must be added here only when the scripts exist. Until
then, write "planned" next to any command in issues or handoffs.

### Planned demo setup

1. Build with deployment mode set to non-local/demo.
2. Confirm the data source is the committed dummy fixture.
3. Run the build gate and artifact scan.
4. Start the built demo in a clean environment with no local data directory.
5. Confirm the "Demo data" banner and dummy provenance on every screen.
6. Confirm no real database connection string or import path is present.

## Ollama and LM Studio

Ollama is Keel's runtime. Keel calls it through a local API; model names,
temperature, context size, and prompt versions come from configuration. Eval
scripts call the same API with the same settings so model comparisons are
reproducible.

### Implemented local evaluation runner

Part A of the candidate-evaluation step is implemented. With Ollama installed
and running locally, start one candidate at a time and run a split, for example:

```sh
npm run eval:run -- --model qwen3.5:9b --split dev
npm run eval:run -- --model qwen3.5:9b --split held_out
```

The runner calls only `http://localhost:11434`, uses synthetic AI-1/AI-2 cases
and the pinned v3 prompts (`ai1/v3`, `ai2/v2`). AI-1 uses `ai1-labels-v1`;
AI-2 uses `ai2-labels-v2` from `ai2-explanation-v2.jsonl`. It records JSON plus
a Markdown summary in the gitignored `eval-runs/` directory. Reports include per-case and per-suite latency, schema
validation, and the suite-specific scoring results. A poor model score is a
measurement, not a harness error. `npm run eval:dry-run` remains model-free and
only validates the datasets. This tooling does not install or download Ollama
models; candidate installation, pulls, and the bake-off remain guided steps for
Paul, with review and winner selection still required. See [the evaluation
dataset guide](../evals/README.md) for score details and report naming.

Planned model roles:

- **Fast model:** classification and drift explanation.
- **Primary model:** filing extraction, scenario translation, action-card
  drafting, and counterarguments.
- **Embedding model:** filing-passage retrieval.

Specific models are chosen by evaluations and recorded in configuration. Do not
hard-code a model name in feature code. Download candidates sequentially, run
the same eval set, keep the winner, and delete losers to control disk use.

LM Studio is optional and outside Keel. It may help Paul audition models in a
graphical interface, but Keel must not depend on it. Models downloaded for LM
Studio do not automatically serve Ollama; expect duplicate disk use if both are
installed.

### AI unavailable troubleshooting — planned behavior

When AI panels show "AI unavailable," check in this order:

1. Is Ollama running?
2. Is the configured model downloaded under exactly that name?
3. Is the model still loading, or did it run out of memory?
4. Is the configured context size too large for available memory?
5. Is the computer asleep, or did the local service stop?
6. Did configuration change the model name without an eval run?

Expected Keel behavior: dashboard numbers, scores, violations, and flags remain
visible; AI text is withheld; the reason and a fix hint are shown. If Keel ever
fills the gap with invented prose, treat that as a defect.

## Configuration preview, apply, and rollback — planned

Configuration changes follow this order:

1. Edit a draft profile or setting.
2. Validate types, ranges, units, and cross-field rules.
3. Preview the effect. Preview is a what-if calculation; it saves nothing and
   trades nothing.
4. Apply only after Paul confirms. Applying changes the yardstick, not the
   holdings.
5. Record an audit entry with parameter, old value, new value, actor, and time.
6. Roll back by reactivating a prior profile version after preview. Rollback
   never rewrites history and never places a trade.

Invalid configuration must be rejected with field-level errors and nothing
partially applied. Safety invariants are not settings: no trade execution, no
real data in non-local deployments, no hosted-model access to real positions,
and no evidence-free AI claims.

Example, with dummy numbers only: if a dummy speculative bucket is 9.4 percent
and Paul previews lowering its cap to 8 percent, the preview shows a breach.
Applying the cap makes the breach official policy. It does not sell anything. A
later import after a separate brokerage trade would show whether the bucket
came back under the cap.

## Backup and restore — planned

Planned backup set:

- timestamped copy of the SQLite database file;
- raw import files and their hashes;
- exported configuration profile;
- prompt versions and model configuration needed to reproduce AI output; and
- this runbook's version or commit identifier.

Backups stay local and gitignored. Do not put real backups in the repository,
demo deployment, issue attachments, or chat.

Planned restore drill:

1. Stop Keel.
2. Copy the current database aside; do not overwrite the only copy.
3. Restore the chosen timestamped database into a scratch local path.
4. Start Keel against the scratch copy.
5. Confirm migrations, provenance, latest snapshot, configuration profile, and
   audit history.
6. Only then replace the live local database, keeping the pre-restore copy until
   Paul confirms the result.

A backup that has never been restored is a hope, not a backup. Run the drill
before relying on the process.

## Demo publish checklist — planned

Publish the dummy demo as soon as practicable after the Phase 1 slice and
guardrails pass. "As soon as practicable" never means skipping a check.

- [ ] Phase 1 acceptance tests pass.
- [ ] Guardrail checklist above passes in CI and in a clean local build.
- [ ] Dummy fixture reviewed by a human for invented values only.
- [ ] No real names, tickers from real holdings, balances, weights, account
      labels, export filenames, or screenshots in code, fixtures, docs, or
      build output.
- [ ] Deployment environment is explicitly non-local/demo.
- [ ] Data source is explicitly `demo` with dataset identifier and version.
- [ ] "Demo data" banner verified on every screen.
- [ ] Hosted model, if any, receives dummy data only and refuses real-position
      payloads.
- [ ] Rollback plan for the demo deployment is known before publishing.
- [ ] After publishing, open the public demo and verify dummy provenance and
      banner from a clean browser session.

## Incident: real data suspected in an artifact or deployment

If real portfolio data is suspected in a build artifact, commit, screenshot,
log, fixture, prompt, or public deployment:

1. **Stop.** Do not publish, merge, deploy, or share the artifact further.
2. **Contain.** Take the deployment offline or restrict access if it is already
   public. Preserve enough metadata to understand scope, but do not copy the
   suspected real values into new places.
3. **Do not "fix forward" quietly.** Deleting a file from the latest commit does
   not remove it from history, caches, artifacts, or other clones.
4. **Remove and rotate.** Remove the artifact or deployment, purge build caches
   where the platform supports it, and rotate any exposed keys or secrets. If a
   credential was exposed, assume it is compromised.
5. **Seek review.** Ask Paul to review scope and next steps before republishing.
   Record what happened in an incident note with dates, systems involved, and
   corrective actions — without including the real values.
6. **Add a regression test.** The guardrail, scan, ignore rule, or review step
   that should have caught it must be strengthened before the next publish.

When in doubt, treat suspected real data as real data until Paul reviews it.

## Routine checks — planned

- Before import: confirm the file is the intended export, preview the diff, and
  check provenance and as-of date.
- Before action cards: confirm every input is inside its freshness budget.
- Before model or prompt changes: run evaluations and record model, prompt
  version, dataset version, and result.
- Before merging: run tests, type checks, guardrail checks, and documentation
  updates in the same pull request.
- Periodically: restore a backup into a scratch path and verify it.

## Configuration and SQLite foundation — implemented

The configuration seed is loaded from `keel.config.yaml`, checked against the
code parameter registry, and cross-validated. The SQLite foundation uses
`node:sqlite`, numbered migrations, WAL mode, and foreign-key enforcement.

```sh
npm run db:migrate
npm run db:seed
```

Local real configuration is allowed for configuration and database startup, but
this step creates no real portfolio data path or import. Demo configuration
uses a separate demo database and synthetic fixture. `data/keel.db`,
`data/keel-demo.db`, WAL sidecars, and backups remain gitignored.

## CSV import — implemented

The import page is at `/import`. Choose a positions CSV, review the preview and
its warnings, confirm the as-of date and any unmapped account labels, then
commit. Preview writes nothing to the positions tables; commit writes the
import, accounts, instruments, and positions in one transaction.

- Demo mode imports only `fixtures/demo/demo-positions.csv`.
- A real import requires `KEEL_DEPLOYMENT=local`, `KEEL_DATA_SOURCE=real`, and
  local `KEEL_ACCOUNT_SALT` and `KEEL_DATASET_ID` values. Imports are refused
  in a non-local deployment.
- Re-importing an identical file is reported as already imported; nothing is
  duplicated.
- Uploaded file contents are never logged. Raw account numbers never leave the
  parser; only a salted hash is stored. The preview shows each account masked
  to its last four characters (for example `••••1234`) so you can recognize
  which account you are labeling; the masked value is never stored or logged.
- Account type is chosen from a dropdown (Rollover IRA, SEP IRA, Roth IRA,
  Traditional IRA, Taxable, Other) rather than free text.
- The positions table has no as-of date, so the preview offers the file date
  only as a labeled guess and the commit refuses without a confirmed date.
- Cost basis stays null; it is never invented.

## Conformity slice — implemented

The home page shows the latest conformity snapshot: score, bucket weights
against their bands, violations ranked by severity with named positions, and
the review queue count. `/review` is the Holdings page: a "Needs your decision"
section lists holdings awaiting a bucket decision, and an "All holdings"
section lists every aggregated holding with its bucket, classification method,
and fundamentals status. Choosing a bucket and giving a reason stores an
override and recomputes conformity. When a local AI-1 eval report exists, an
inspection section shows Paul's label beside AI-1's answer, including rejected
outputs, the exact numbers that failed verification, and the supplied fact
values. Inspection is gated: it is only read when the deployment is local and
the data source is real, and only a report whose dataset matches the active one
is displayed. A disagreement is inspection material, never an instruction to
change Paul's label.

- Classification order is override > deterministic instrument rule > review
  queue. No AI-1 calls and no fundamentals fetching in this step.
- The conformity engine is a pure function; every threshold, weight, and
  tolerance comes from the active profile.
- The theme cap is evaluated only when theme tags exist. With no tags it is
  excluded from the score denominator and the snapshot records why.
- Import commit creates a snapshot in the same transaction and returns its
  `snapshotId`.
- `POST /api/v1/conformity/run` recomputes from stored inputs.
- `GET /api/v1/conformity/latest?explain=true` adds an AI-2 explanation. Every
  number is checked against the computed facts; unverified text is replaced by
  template text. With Ollama stopped the dashboard still works and says why.
- Demo mode seeds positions, classifications, and a snapshot from the synthetic
  fixture, so the demo dashboard shows a real conformity result on dummy data.
  The fixture states each position's bucket, because the demo has no
  fundamentals data and the deterministic rules alone would leave every
  operating company unclassified. Those stated buckets are recorded as demo
  overrides, so the stored classification method stays truthful. The fixture is
  tuned to score in the mid-range with one named violation, so the demo shows
  both a plausible score and a working violations panel.

### Review progress wording

The review page counts holdings by how each was classified: manual labels,
deterministic rules, registry hints, AI-1 (always zero until AI-1 exists), and
unclassified. When nothing is waiting it says all holdings are classified
rather than reporting a manual-label count that reads like unfinished work.

The counts come from the same classification pipeline the conformity engine
uses, not from stored classification rows. Deterministic rules and registry
hints are computed during a conformity run and are not always persisted as
rows, so counting stored rows alone reported holdings as unclassified while the
engine had already filed them — progress said "still need a bucket" next to an
empty queue. One source of truth: the engine's decisions.

### Extending the instrument registry

The Vanguard CSV carries no instrument-type field, so imported instruments
arrive type-unknown and the deterministic rules never fire. The built-in
registry in `src/domain/conformity/instrument-registry.ts` supplies types for
well-known cash-like and fund instruments, matched by exact symbol. To add an
instrument, append an entry with its symbol, name, instrument type, and a short
note; the type is applied on the next conformity run, including to instruments
imported earlier. The registry is extensible data, not policy: it says what an
instrument _is_, never which bucket it belongs in — bucket assignment stays in
the classification rules and the policy profile. Unknown symbols stay unknown;
never infer a type from ticker shape or from name substrings. A new instrument
type needs a migration to widen the `instrument_type` CHECK constraint.

The registry only refines a _generic_ stored type (`etf`, `other`, or empty).
A specific type already on the instrument — whether from an earlier registry
entry or from Paul's own classification — is never overwritten, so a hand-typed
instrument stays as Paul typed it.

An entry may also carry an optional `bucketHint`. A hint names a bucket for one
symbol where the instrument type alone does not decide one — for example EWY
and XAR, which are generic equity ETFs that would otherwise sit in the review
queue. Hints are per-symbol decisions, and adding one is a policy choice, not a
typing fix: it says where a particular holding belongs, which is the same kind
of judgment as a bucket band. Classification order is unchanged — Paul's
override wins first, then a deterministic instrument rule, then the registry
hint, then the review queue. A hint is recorded with its own method
(`registry_hint`) and evidence naming the registry entry, so the dashboard and
audit trail never claim a rule or a manual label fired. A generic ETF with no
hint still queues with reason `ambiguous_instrument`.

### Snapshot as-of date

A snapshot's `as_of_at` is the as-of date of the import the positions came
from, not the moment the calculation ran. The run timestamp is recorded
separately as `created_at` and exposed on the snapshot record as `computedAt`.
The dashboard shows the as-of date in local time, so an evening run never
displays tomorrow's date.

Contract 1.3.0 (ADR 0009) types `ConformitySnapshot.asOf` as `format: date` and
requires `computedAt` as a `date-time`. The conformity endpoints return both.
Clients must not parse snapshot `asOf` as a timestamp.

### Fundamentals and AI-1 classification

Step 7 adds SEC fundamentals and AI-1 classification, still TypeScript-only.

**SEC fetch.** `src/domain/fundamentals/sec.ts` resolves a ticker to a CIK from
SEC's public ticker file, then fetches companyfacts XBRL from data.sec.gov. No
API key. The User-Agent, rate ceiling, and timeout come from `data.sec.*` in
configuration; SEC fair access is under ten requests per second. Responses are
cached in the `fundamentals` table with a fetched-at timestamp. The cache is
auditable data, not Redis. Demo mode never calls SEC: it seeds synthetic
fundamentals from `src/domain/fundamentals/demo.ts`.

**Cache pruning.** A full companyfacts payload carries hundreds of concepts and
every historical period, which grew the local database to roughly 108 MB after
40 holdings. `src/domain/fundamentals/prune.ts` keeps an explicit allow-list of
concepts and a bounded number of distinct periods per concept, preserving
units, period dates, form, and accession references. The bound counts distinct
period ends, so duplicate and restated filings cannot consume the budget; the
most recent accession wins for a restated period. US GAAP, IFRS, and `dei`
taxonomies are retained, so a foreign filer's partial evidence is kept rather
than discarded. Fact computation still reads US GAAP only, so a foreign filer
remains an explicit data gap. Each cached row records the pruning version that
produced it; a row from an older version is refetched on the next refresh.

**Fact computation.** `src/domain/fundamentals/facts.ts` computes every number
AI-1 sees: trailing-twelve-month net income, operating cash flow, revenue,
diluted EPS, total debt, cash, and trailing P/E from the latest imported share
price. Each fact carries an ID, value, unit, period, and source filing
reference. A missing or ambiguous concept produces an explicit data-gap fact,
never a guessed zero. A stale price is flagged, never silently reused.

Trailing-twelve-month figures are built from the filings rather than taken from
the latest annual report. Entries are classified by period duration (a quarter
is roughly 80 to 100 days, an annual period roughly 300 to 400 days, anything
between is year-to-date), filtered by unit so dollars and per-share figures are
never merged, and deduplicated so the latest accession wins for a restated
period. TTM is four contiguous discrete quarters when the data supports it,
otherwise the latest annual plus the current year-to-date span minus the
prior-year year-to-date span. When neither is available the fact is an explicit
data gap. Each fact records the period start and end it actually covers.

**Sector evidence.** `src/domain/fundamentals/sic.ts` maps the SEC's Standard
Industrial Classification code to a broad sector label deterministically. The
SIC code and description are fetched from SEC submissions during a fundamentals
refresh and cached alongside the payload. AI-1 receives `fact_sector` and
`fact_industry`; a filer with no SIC code, such as a fund or a foreign filer
without one, produces an explicit data gap rather than a guessed sector. Sector
is evidence for a holding's role, never a bucket decision on its own.

**AI-1 gateway.** `src/domain/conformity/ai1.ts` calls the fast model with
prompt `ai1/v3`, injecting `classification.fitsPreferenceMaxPe` from
configuration. Output is validated against the AI-1 contract: schema, bucket
enum, every cited fact ID exists, and no number appears in evidence text that
was not supplied. Invalid output is rejected, regenerated once, then queued for
review with the failure recorded. AI-1 is never called without computed facts.

**Pipeline placement.** Override wins first, then deterministic rule, then
registry hint, then AI-1, then the review queue. Deterministic review forcing
applies regardless of model confidence: data gaps, stale fundamentals or price,
a P/E within the configured margin of the ceiling, negative or distorted
earnings, a foreign filer, or confidence below
`classification.autoAcceptConfidence`. Auto-accepted results store method `ai`
with model, prompt version, confidence, and cited fact IDs.

**Evaluation against Paul's labels.** `npm run eval:ai1-local -- --dataset
<datasetId>` runs AI-1 over holdings Paul has labeled and reports agreement by
bucket. It changes no stored classification and writes its report to
`eval-local/`, which is gitignored. Paul's labels are ground truth; a
disagreement is a prompt, fact, or policy question, never an automatic label
change.

**Refreshing fundamentals.** The dashboard's "Refresh fundamentals" button
calls `POST /api/v1/fundamentals/refresh`, which fetches SEC data for every
operating-company holding whose fundamentals are missing or older than
`data.refreshCadenceDays.fundamentals`, regardless of how it was classified or
whether it is still queued. Money-market, bond, gold, and generic ETF
instruments are excluded: they have no company fundamentals to fetch. Requests
respect `data.sec.rateLimitPerSecond`. The response summarises what happened as
counts (fetched, cached, failed, data gaps) plus a per-ticker outcome list. A
foreign filer or an unresolvable ticker reports as a data gap, never a silent
skip. Demo mode never calls SEC: the button is replaced by a note that the demo
uses synthetic fundamentals, and the route returns `skipped: true` with a
reason.

**P/E ceiling margin.** `classification.peCeilingMarginPct` (default 10, range
0–50) is the share of `classification.fitsPreferenceMaxPe` within which a
trailing P/E forces review regardless of model confidence. A margin of 0
disables the check.
