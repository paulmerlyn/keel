# Keel data dictionary

Status: reviewed by Paul on December 29, 2026; Phase 1 data model. This document defines the local
SQLite data model. It is written for Paul and for Copilot: implement the tables,
keys, and invariants here before inventing new storage shapes.

All examples use fictional tickers (`ACME`, `DEMO`, `CAND`) and dummy numbers.
No real holdings, balances, weights, account labels, or export filenames belong
in this document, in fixtures, in tests, in screenshots, or in prompts.

## 1. Plain-English model

Keel stores dated snapshots, not just “current state.” A **conformity snapshot**
is a saved record of one calculation: the positions used, the policy/profile
version used, the score, the violations, and the drift. Because the inputs are
stored with the result, a past score can be reproduced and compared fairly.

Example: if the dummy portfolio scores 98.0 on 2027-01-15 under profile v1, and
91.0 after a policy edit, Keel can show whether the change came from market
movement, a trade, a reclassification, or simply a stricter yardstick.

Core rules:

- **Deterministic code owns numbers.** The database stores computed facts and
  the inputs needed to recompute them. AI text is stored separately with model,
  prompt version, confidence, and evidence links.
- **Money is integer cents.** Columns ending `_usd_cents` are SQLite `INTEGER`.
  Example: `$12,500.00` is `1250000`. Display strings are derived, not stored
  as the source of truth.
- **Percentages are percentage points.** A `REAL` value of `12.5` means 12.5%.
  Columns ending `_pp` store differences between percentages. Example: 10% to
  12.5% is `+2.5` percentage points.
- **Provenance is mandatory.** Every dataset and every computed snapshot says
  whether it came from `real` local data or synthetic `demo` data.
- **Real data is local-only.** A non-local deployment may use only `demo`
  provenance. This is a safety invariant, not a tunable parameter.
- **History is append-only where it matters.** Imports, profile versions,
  snapshots, overrides, audit rows, and AI calls are not silently rewritten.
  Corrections create new rows or new versions.

## 2. Conventions

### 2.1 Types and naming

SQLite is dynamically typed, so the schema must still declare precise types and
constraints. Use these conventions:

| Concept | SQLite type | Example | Notes |
| --- | --- | --- | --- |
| Primary key ID | `TEXT` | `snap_demo_001` | Prefixed, opaque, sortable enough for debugging. Do not encode real account data in IDs. |
| Foreign key | `TEXT` or `INTEGER` | `dataset_id` | Must match the referenced primary key type. Enable `PRAGMA foreign_keys = ON`. |
| Money | `INTEGER` | `market_value_usd_cents = 3000000` | Integer cents only. Signed where impact/loss is meaningful. |
| Percentage / pp | `REAL` | `weight_pct = 30.0` | Percentage points, never fractions such as `0.30`. |
| Ratio / confidence | `REAL` | `confidence = 0.52` | Unitless, normally 0–1. Validate range with `CHECK`. |
| Shares | `REAL` | `shares = 250.0` | Fractional shares allowed. Do not use shares for money math without price cents. |
| Date | `TEXT` | `as_of_date = '2027-01-15'` | ISO date, `YYYY-MM-DD`. |
| Timestamp | `TEXT` | `created_at = '2027-01-15T21:00:00Z'` | ISO 8601 UTC. Store UTC; display local time in the UI. |
| Boolean | `INTEGER` | `active = 1` | `CHECK (active IN (0,1))`. |
| JSON | `TEXT` | `params_json` | Validated by application schemas before insert; add `CHECK (json_valid(...))` where practical. |
| Hash | `TEXT` | `file_sha256` | Lowercase hex. Used for duplicate detection and audit, not as a secret. |

Table and column names use `snake_case`. API fields use `camelCase`; the mapping
is mechanical (`market_value_usd_cents` → `marketValueUsdCents`).

### 2.2 Provenance

Every dataset carries:

- `source`: `real` or `demo`.
- `dataset_id`: stable identifier, for example `demo-portfolio`.
- `dataset_version`: version of the dataset definition or fixture.

Rows derived from a dataset either reference `dataset_id` directly or reach it
through a snapshot/import foreign key. Do not rely on a global “current source”
flag to interpret old rows; provenance must travel with the row.

Startup and build guardrails must fail closed:

- Non-local deployment + `source != 'demo'` → refuse to start / fail CI.
- Missing or ambiguous deployment environment → treat as non-local.
- Demo UI always shows a persistent “Demo data” banner.

### 2.3 Freshness

A **freshness budget** is a dataset’s maximum allowed age. Each source row
stores `as_of_date` or `as_of_at`, plus `fetched_at`/`imported_at` where
relevant. The UI derives age and stale state from the active profile’s
`data.stalenessLimitDays.*` parameters; do not store a permanent `stale` boolean
as truth, because budgets are tunable.

Phase 1 starting budgets from the TRD are proposals in configuration, not
database constants: positions 7 days, prices 1 day. Later phases add filings,
fundamentals, and earnings budgets. Stale inputs are labeled; later action cards
are blocked when required inputs exceed budget.

### 2.4 Timestamps and dates

- `as_of_date`: the market/portfolio date the data describes.
- `as_of_at`: timestamp form when intraday precision matters.
- `created_at`: when Keel created the row.
- `updated_at`: only for genuinely mutable rows such as review-queue status.
- `applied_at`, `committed_at`, `resolved_at`, `expires_at`: domain events.

Never use file modification time as `as_of_date` if the CSV contains a clearer
statement date. If the date is inferred, store the inference in import warnings.

### 2.5 IDs and idempotency

IDs are generated by application code with a type prefix: `imp_`, `snap_`,
`aud_`, `rev_`, `ai_`, `eval_`, `card_`, `scr_`. Demo IDs include `demo` so
artifact scans can distinguish them. Real IDs must not contain tickers, account
labels, balances, or dates that reveal more than necessary in logs.

Idempotency keys from API requests are stored with a hash of the canonical
request body. Same key + same body returns the original result. Same key +
different body is a conflict.

### 2.6 Vanguard CSV export format (inspected December 29, 2026)

A sample Vanguard export was inspected for structure only. No real rows,
account numbers, balances, or filenames are recorded here. The file contains
**two tables in one CSV**:

1. A positions table first, with this exact header plus a trailing empty
   field: `Account Number`, `Investment Name`, `Symbol`, `Shares`,
   `Share Price`, `Total Value`.
2. Blank separator lines, then a transaction-history table with its own
   header (`Trade Date`, `Settlement Date`, `Transaction Type`, and related
   fields). Phase 1 imports positions only: the importer must stop at the
   transaction header and report that transaction history was present but
   ignored, never parse those rows as positions.

Positions-table facts the importer must handle:

- Account groups are separated by blank lines; the positions header appears
  once and is not repeated. The account number is repeated on every row.
- The same symbol may appear in more than one account. That is normal:
  keep one position row per account and aggregate by company for policy
  checks such as the single-name cap.
- Shares may be fractional. Parse shares and prices as decimal text, not
  binary floating-point shortcuts, before converting for storage.
- Share prices may carry sub-cent precision (four decimal places in the
  sample). `Total Value` is therefore the authoritative position value:
  convert it to integer cents for `market_value_usd_cents`. Store the exact
  share price internally as integer microdollars (millionths of a dollar);
  the frozen API's `priceUsdCents` is a rounded display value.
- Money fields are plain decimals in the sample: no dollar signs, thousands
  commas, or parentheses. The parser should still tolerate those forms and
  a UTF-8 byte-order mark or CRLF line endings, and warn rather than guess
  when a value cannot be parsed.
- A zero-share, zero-value row can appear. Surface it in the import preview
  as a warning and exclude it from weights and classification; do not drop
  it silently.
- Cash and money-market holdings appear as ordinary rows with symbols.
  Instrument typing, not the CSV, decides that they are cash-like.
- The positions table carries **no as-of date, account label, account type,
  cost basis, or currency**. The importer must ask Paul to confirm the
  as-of date (file date may be offered only as a labeled guess) and, on
  first import, map each account number to a local label and type. Cost
  basis stays null; never invent it.
- Account numbers are local-only identifiers. Store only a salted hash for
  matching future imports; never put a raw account number in logs, demo
  data, fixtures, screenshots, or API responses.

Acceptance tests use a synthetic file with the same two-table shape:
multiple accounts, a repeated symbol across accounts, fractional shares, a
sub-cent price, a zero-share row, a money-market row, blank separators, and
a transaction section that must be ignored.

## 3. Phase 1 tables

The Phase 1 core is: datasets, imports, accounts, instruments, positions,
classifications, policy profiles, config audit, conformity snapshots,
violations, drift, audit log, AI calls, review queue, and overrides.

### 3.1 `datasets`

One row per logical portfolio dataset definition. The committed demo fixture is
a dataset; a local real import stream is another dataset. Do not mix real and
demo positions in one dataset.

| Column | Type | Key / constraint | Meaning |
| --- | --- | --- | --- |
| `dataset_id` | `TEXT` | PK | Example `demo-portfolio`. |
| `source` | `TEXT` | `CHECK (source IN ('real','demo'))` | Provenance. |
| `dataset_version` | `TEXT` | NOT NULL | Fixture/schema version for this dataset definition. |
| `display_name` | `TEXT` | NOT NULL | Human label. Demo labels must say demo/dummy. |
| `created_at` | `TEXT` | NOT NULL | UTC timestamp. |
| `retired_at` | `TEXT` | NULL | Set instead of deleting history. |

Indexes: `source`, `retired_at`.

### 3.2 `imports`

One row per CSV upload preview/commit. The raw real file stays local and
gitignored; the database stores its hash and parse metadata, not a public copy.

| Column | Type | Key / constraint | Meaning |
| --- | --- | --- | --- |
| `import_id` | `TEXT` | PK | Example `imp_demo_001`. |
| `dataset_id` | `TEXT` | FK → `datasets.dataset_id` | Provenance through dataset. |
| `status` | `TEXT` | `CHECK IN ('preview','committed','rejected','superseded')` | Preview saves nothing as positions until commit. |
| `as_of_date` | `TEXT` | NOT NULL | Statement/portfolio date from the file. |
| `file_name_local` | `TEXT` | NULL | Local-only original filename. Never export to demo/logs shared outside the machine. |
| `file_sha256` | `TEXT` | NOT NULL | Duplicate detection. Unique with dataset where appropriate. |
| `raw_file_path_local` | `TEXT` | NULL | Gitignored local path, if retained. Null for demo fixture imports. |
| `row_count` | `INTEGER` | NOT NULL, `>= 0` | Parsed data rows. |
| `warnings_json` | `TEXT` | NOT NULL DEFAULT `'[]'` | Row warnings; warnings do not block, unparseable rows do. |
| `diff_json` | `TEXT` | NOT NULL DEFAULT `'{}'` | New/changed/closed summary shown at preview. |
| `idempotency_key` | `TEXT` | NULL, unique when present | API retry protection. |
| `request_hash` | `TEXT` | NULL | Canonical request hash for idempotency conflict checks. |
| `created_at` | `TEXT` | NOT NULL | Preview creation time. |
| `committed_at` | `TEXT` | NULL | Set once at commit. |
| `snapshot_id` | `TEXT` | FK → `conformity_snapshots.snapshot_id`, NULL | Snapshot created by commit. |

Indexes: `(dataset_id, as_of_date)`, `(dataset_id, file_sha256)`, `status`.

Rule: committing an import, inserting positions, updating classifications, and
creating the conformity snapshot happen in one transaction.

### 3.3 `accounts`

Account labels are local metadata. Demo accounts are fictional. Real account
labels must never appear in committed fixtures, docs, screenshots, or demo data.

| Column | Type | Key / constraint | Meaning |
| --- | --- | --- | --- |
| `account_id` | `TEXT` | PK | Example `demo_retirement`. |
| `dataset_id` | `TEXT` | FK → `datasets.dataset_id` | Owning dataset/provenance. |
| `label` | `TEXT` | NOT NULL | Display label. |
| `account_type` | `TEXT` | NOT NULL | Example `taxable`, `retirement`, `cash`. Keep generic in demo data. |
| `source_ref_hash` | `TEXT` | NULL | Salted hash of the brokerage account number, for matching future imports. Raw account numbers are never stored or logged. Null for demo accounts. |
| `created_at` | `TEXT` | NOT NULL | UTC timestamp. |
| `retired_at` | `TEXT` | NULL | Hide closed accounts without deleting history. |

Unique: `(dataset_id, label)`.

### 3.4 `instruments`

The security master. Every ticker is typed once because analysis validity
depends on it: an ETF has no earnings of its own, a money-market fund is cash-like,
and a foreign ADR may have only partial filing data.

| Column | Type | Key / constraint | Meaning |
| --- | --- | --- | --- |
| `ticker` | `TEXT` | PK | Uppercase symbol. Fictional in fixtures. |
| `name` | `TEXT` | NULL | Company/fund name. Fictional in fixtures. |
| `instrument_type` | `TEXT` | CHECK enum | `us_operating_company`, `foreign_adr`, `etf`, `money_market_fund`, `bond_fund`, `other`. |
| `cik` | `TEXT` | NULL | SEC Central Index Key when known; public identifier, still avoid real fixture rows. |
| `exchange` | `TEXT` | NULL | Listing exchange if known. |
| `currency` | `TEXT` | NOT NULL DEFAULT `'USD'` | Pricing currency. |
| `themes_json` | `TEXT` | NOT NULL DEFAULT `'[]'` | User-editable theme tags, for example `["ai_datacenter"]`. |
| `sector` | `TEXT` | NULL | Optional sector label. |
| `created_at` | `TEXT` | NOT NULL | UTC timestamp. |
| `updated_at` | `TEXT` | NOT NULL | Last metadata edit. |

Theme tags are many-to-many conceptually. Phase 1 may store JSON for simplicity;
if theme queries become hot or need referential integrity, normalize into
`instrument_themes(ticker, theme)` in a migration.

### 3.5 `positions`

Immutable position rows for one committed import/snapshot. A later import creates
new rows; it does not overwrite the prior snapshot’s positions.

| Column | Type | Key / constraint | Meaning |
| --- | --- | --- | --- |
| `position_id` | `TEXT` | PK | Opaque row ID. |
| `import_id` | `TEXT` | FK → `imports.import_id` | Import that supplied the row. |
| `dataset_id` | `TEXT` | FK → `datasets.dataset_id` | Provenance, denormalized for guardrail queries. |
| `account_id` | `TEXT` | FK → `accounts.account_id` | Holding account. |
| `ticker` | `TEXT` | FK → `instruments.ticker` | Security held. |
| `as_of_date` | `TEXT` | NOT NULL | Portfolio date. |
| `shares` | `REAL` | NOT NULL | Fractional shares allowed. |
| `price_usd_microdollars` | `INTEGER` | NULL | Exact price per share in millionths of a dollar when known, preserving sub-cent prices from the export. The API rounds to `priceUsdCents` for display. |
| `market_value_usd_cents` | `INTEGER` | NOT NULL | Position value in cents. |
| `cost_basis_usd_cents` | `INTEGER` | NULL | Null when the export omits it; never invent. |
| `weight_pct` | `REAL` | NOT NULL | Percentage points of total portfolio value at snapshot time. |
| `source_row_number` | `INTEGER` | NULL | CSV row for debugging parse issues locally. |
| `created_at` | `TEXT` | NOT NULL | UTC timestamp. |

Unique: `(import_id, account_id, ticker)` unless the source legitimately has
multiple lots; if lots appear, add `lot_id` rather than merging silently.
Indexes: `(dataset_id, as_of_date)`, `ticker`, `account_id`.

Weights are stored for reproducibility, but the conformity engine must be able
to recompute them from market values and total value. A mismatch is a bug or a
data-quality warning, not something AI explains away.

### 3.6 `classifications`

Current and historical bucket assignment per ticker. Deterministic rules run
first; AI-1 handles borderline cases; a user override always wins.

| Column | Type | Key / constraint | Meaning |
| --- | --- | --- | --- |
| `classification_id` | `TEXT` | PK | Opaque row ID. |
| `ticker` | `TEXT` | FK → `instruments.ticker` | Classified instrument. |
| `dataset_id` | `TEXT` | FK → `datasets.dataset_id` | Provenance context. Demo classifications do not silently become real ones. |
| `bucket_id` | `TEXT` | CHECK enum | `fits_preference`, `quality_expensive`, `diversifiers`, `speculative_tail`, `cash`, `unclassified`. |
| `method` | `TEXT` | CHECK enum | `deterministic_rule`, `ai`, `user_override`, `unclassified`. |
| `confidence` | `REAL` | NULL, 0–1 | Required for AI method; null for pure rules/overrides unless recorded. |
| `evidence_json` | `TEXT` | NOT NULL DEFAULT `'[]'` | Evidence items with claim/source/citation fields. |
| `counter_evidence_json` | `TEXT` | NOT NULL DEFAULT `'[]'` | Strongest contrary evidence. |
| `model` | `TEXT` | NULL | Required when `method='ai'`. |
| `prompt_version` | `TEXT` | NULL | Required when `method='ai'`, example `ai1/v1`. |
| `ai_call_id` | `TEXT` | FK → `ai_calls.ai_call_id`, NULL | Audit link. |
| `effective_from` | `TEXT` | NOT NULL | Timestamp this classification became effective. |
| `effective_to` | `TEXT` | NULL | Null means current for that dataset/ticker. |
| `created_at` | `TEXT` | NOT NULL | UTC timestamp. |

Indexes: `(dataset_id, ticker, effective_to)`, `bucket_id`, `method`.

Rule: at most one current classification per `(dataset_id, ticker)` where
`effective_to IS NULL`. Enforce in a transaction and, where SQLite allows, with
a partial unique index.

### 3.7 `policy_profiles`

Versioned configuration profiles. The policy is the `policy.*` group inside the
profile; `GET /policies/current` is a view over the active profile, not a second
source of truth.

| Column | Type | Key / constraint | Meaning |
| --- | --- | --- | --- |
| `profile_version` | `INTEGER` | PK | Monotonic version number. |
| `name` | `TEXT` | NOT NULL | Human label, for example `Demo balanced profile`. |
| `params_json` | `TEXT` | NOT NULL | Full validated parameter map. |
| `parent_version` | `INTEGER` | FK → `policy_profiles.profile_version`, NULL | Version this was derived from. |
| `is_preset` | `INTEGER` | NOT NULL DEFAULT 0 | Boolean. Presets are starting points, not advice. |
| `active` | `INTEGER` | NOT NULL DEFAULT 0 | Boolean; exactly one active profile. |
| `change_reason` | `TEXT` | NULL | Why the version was created. |
| `created_at` | `TEXT` | NOT NULL | UTC timestamp. |
| `applied_at` | `TEXT` | NULL | Last time this version became active. |

Indexes: `active`, `parent_version`.

Rules: profiles are immutable after creation. Editing creates a new version.
Rollback re-activates an old version. Changing policy changes the yardstick; it
never changes holdings and never trades.

### 3.8 `config_audit`

Field-level audit for configuration changes and activations.

| Column | Type | Key / constraint | Meaning |
| --- | --- | --- | --- |
| `config_audit_id` | `TEXT` | PK | Example `aud_demo_002` or a config-specific prefix. |
| `profile_version` | `INTEGER` | FK → `policy_profiles.profile_version` | Resulting or activated version. |
| `parameter_name` | `TEXT` | NULL | Null for whole-profile activation. |
| `old_value_json` | `TEXT` | NULL | Prior JSON value. |
| `new_value_json` | `TEXT` | NULL | New JSON value. |
| `actor` | `TEXT` | NOT NULL | `user`, `system`, `migration`, or `preset_seed`. |
| `reason` | `TEXT` | NULL | User/system reason. |
| `created_at` | `TEXT` | NOT NULL | UTC timestamp. |

Indexes: `profile_version`, `parameter_name`, `created_at`.

### 3.9 `conformity_snapshots`

One row per conformity calculation. This is the reproducibility anchor for the
dashboard.

| Column | Type | Key / constraint | Meaning |
| --- | --- | --- | --- |
| `snapshot_id` | `TEXT` | PK | Example `snap_demo_001`. |
| `dataset_id` | `TEXT` | FK → `datasets.dataset_id` | Provenance. |
| `import_id` | `TEXT` | FK → `imports.import_id`, NULL | Positions source, when applicable. |
| `profile_version` | `INTEGER` | FK → `policy_profiles.profile_version` | Yardstick used. |
| `policy_version` | `INTEGER` | NOT NULL | Policy view version; normally equals profile version in Phase 1. |
| `as_of_at` | `TEXT` | NOT NULL | Moment the snapshot describes. |
| `compare_to_snapshot_id` | `TEXT` | FK → `conformity_snapshots.snapshot_id`, NULL | Drift baseline. |
| `score` | `REAL` | NOT NULL, 0–100 | Explainable conformity score. |
| `total_value_usd_cents` | `INTEGER` | NOT NULL | Denominator for weights. |
| `buckets_json` | `TEXT` | NOT NULL | Bucket weights, targets, bands, distances. |
| `explanation_text` | `TEXT` | NULL | AI-2 or template narrative after number checking. |
| `explanation_source` | `TEXT` | NULL CHECK | `ai` or `template`. |
| `explanation_model` | `TEXT` | NULL | Required when source is `ai`. |
| `explanation_prompt_version` | `TEXT` | NULL | Required when source is `ai`. |
| `numbers_verified` | `INTEGER` | NULL | Boolean; must be 1 before AI text is displayed. |
| `ai_status` | `TEXT` | NOT NULL | `available`, `unavailable`, `not_requested`, `degraded`. |
| `ai_unavailable_reason` | `TEXT` | NULL | Plain-English reason when applicable. |
| `fix_hint` | `TEXT` | NULL | Plain-English fix hint. |
| `audit_id` | `TEXT` | FK → `audit_log.audit_id`, NULL | API/audit pointer. |
| `created_at` | `TEXT` | NOT NULL | UTC timestamp. |

Indexes: `(dataset_id, as_of_at)`, `profile_version`, `import_id`.

### 3.10 `conformity_violations`

Normalized violations for querying and ranking. The snapshot may also carry a
JSON copy for exact API reproduction, but this table is the queryable record.

| Column | Type | Key / constraint | Meaning |
| --- | --- | --- | --- |
| `violation_id` | `TEXT` | PK | Opaque row ID. |
| `snapshot_id` | `TEXT` | FK → `conformity_snapshots.snapshot_id` | Owning snapshot. |
| `rule_id` | `TEXT` | NOT NULL | Example `speculative_tail_cap`, `unclassified_max`. |
| `bucket_id` | `TEXT` | NULL | Bucket involved, when applicable. |
| `severity` | `TEXT` | CHECK enum | `info`, `warn`, `critical`. |
| `weight_pct` | `REAL` | NULL | Actual weight in percentage points. |
| `min_pct` / `max_pct` | `REAL` | NULL | Band/cap values. |
| `distance_pp` | `REAL` | NOT NULL, `>= 0` | Distance outside the band/cap. |
| `points_lost` | `REAL` | NOT NULL, `>= 0` | Score deduction. |
| `positions_json` | `TEXT` | NOT NULL DEFAULT `'[]'` | Tickers causing or contributing to the violation. |
| `days_open` | `INTEGER` | NULL | How long the condition has persisted, when known. |
| `message` | `TEXT` | NOT NULL | Plain-English explanation from deterministic code/templates. |
| `created_at` | `TEXT` | NOT NULL | UTC timestamp. |

Indexes: `snapshot_id`, `rule_id`, `severity`.

### 3.11 `drift_entries`

Drift decomposition by bucket. Components must sum to the total within a small
rounding tolerance; a test should enforce this.

| Column | Type | Key / constraint | Meaning |
| --- | --- | --- | --- |
| `drift_id` | `TEXT` | PK | Opaque row ID. |
| `snapshot_id` | `TEXT` | FK → `conformity_snapshots.snapshot_id` | Current snapshot. |
| `compare_to_snapshot_id` | `TEXT` | FK → `conformity_snapshots.snapshot_id`, NULL | Baseline snapshot. |
| `bucket_id` | `TEXT` | NOT NULL | Bucket measured. |
| `total_pp` | `REAL` | NOT NULL | Total weight change in percentage points. |
| `price_pp` | `REAL` | NOT NULL | Market-price contribution. |
| `trade_pp` | `REAL` | NOT NULL | Buys/sells contribution inferred from position changes. |
| `income_pp` | `REAL` | NOT NULL | Dividends/interest contribution when identifiable. |
| `reclassification_pp` | `REAL` | NOT NULL | Bucket-assignment change contribution. |
| `top_contributors_json` | `TEXT` | NOT NULL DEFAULT `'[]'` | Tickers with largest contribution. |
| `created_at` | `TEXT` | NOT NULL | UTC timestamp. |

Unique: `(snapshot_id, bucket_id)`.

Example: quality value rises from 35.0% to 36.0%. `total_pp = 1.0`,
`price_pp = 0.8`, `income_pp = 0.2`, `trade_pp = 0.0`. The story is “the market
moved it,” not “you traded.”

### 3.12 `audit_log`

General audit trail for API actions and computed results. AI-specific detail
also goes in `ai_calls`.

| Column | Type | Key / constraint | Meaning |
| --- | --- | --- | --- |
| `audit_id` | `TEXT` | PK | Example `aud_demo_004`. |
| `event_type` | `TEXT` | NOT NULL | Example `import_committed`, `config_applied`, `conformity_run`. |
| `dataset_id` | `TEXT` | FK → `datasets.dataset_id`, NULL | Provenance when relevant. |
| `actor` | `TEXT` | NOT NULL | `user`, `system`, `migration`. |
| `entity_type` | `TEXT` | NULL | Example `import`, `profile`, `snapshot`. |
| `entity_id` | `TEXT` | NULL | Referenced entity ID/version as text. |
| `summary` | `TEXT` | NOT NULL | Plain-English summary without real balances in shared logs. |
| `details_json` | `TEXT` | NOT NULL DEFAULT `'{}'` | Structured details. Local-only if it contains real data. |
| `idempotency_key` | `TEXT` | NULL | Request key when applicable. |
| `created_at` | `TEXT` | NOT NULL | UTC timestamp. |

Indexes: `created_at`, `event_type`, `(entity_type, entity_id)`.

### 3.13 `ai_calls`

Every model call, no exceptions. This table proves which model/prompt produced
which output and whether validation passed.

| Column | Type | Key / constraint | Meaning |
| --- | --- | --- | --- |
| `ai_call_id` | `TEXT` | PK | Example `ai_demo_001`. |
| `ai_point` | `TEXT` | NOT NULL | `AI-1` through `AI-10`. |
| `dataset_id` | `TEXT` | FK → `datasets.dataset_id`, NULL | Provenance of inputs. |
| `provider` | `TEXT` | NOT NULL | Example `ollama`; hosted providers only for demo data. |
| `model` | `TEXT` | NOT NULL | Configured model identifier. |
| `prompt_version` | `TEXT` | NOT NULL | Example `ai1/v1`. |
| `schema_version` | `TEXT` | NOT NULL | Output contract version. |
| `temperature` | `REAL` | NOT NULL | Sampling setting used. |
| `context_tokens` | `INTEGER` | NOT NULL | Context budget used. |
| `input_hash` | `TEXT` | NOT NULL | Hash of canonical input; avoid storing real prompts in shared places. |
| `input_json_local` | `TEXT` | NULL | Local-only debug payload if retained. Never commit/export real payloads. |
| `output_json` | `TEXT` | NULL | Validated structured output, or null on failure. |
| `raw_output_local` | `TEXT` | NULL | Local-only raw model text for debugging invalid output. |
| `schema_valid` | `INTEGER` | NOT NULL | Boolean. Invalid output is rejected, not repaired by hope. |
| `evidence_check` | `TEXT` | NOT NULL | `passed`, `failed`, `not_applicable`. |
| `number_check` | `TEXT` | NOT NULL | `passed`, `failed`, `not_applicable`. |
| `confidence` | `REAL` | NULL, 0–1 | Model-reported confidence when the contract includes it. |
| `latency_ms` | `INTEGER` | NULL | Wall-clock latency. |
| `queue_wait_ms` | `INTEGER` | NOT NULL DEFAULT 0 | AI-10 time spent waiting in the explicit manual or preparation queue. |
| `validation_attempt` | `INTEGER` | NOT NULL DEFAULT 1 | AI-10 attempt number; a second attempt follows invalid output. |
| `output_length` | `INTEGER` | NOT NULL DEFAULT 0 | AI-10 response character count, not the response text. |
| `prompt_tokens` / `completion_tokens` | `INTEGER` | NULL | Token counts when the runtime reports them. |
| `status` | `TEXT` | NOT NULL | `succeeded`, `invalid_output`, `unavailable`, `timeout`, `rejected`. |
| `error_code` | `TEXT` | NULL | Example `AI_UNAVAILABLE`, `SCHEMA_INVALID`. |
| `error_message` | `TEXT` | NULL | Plain-English reason. |
| `fix_hint` | `TEXT` | NULL | Example “Start Ollama, then retry.” |
| `created_at` | `TEXT` | NOT NULL | UTC timestamp. |

Indexes: `(ai_point, created_at)`, `model`, `prompt_version`, `status`.
AI-10 stores no request values or generated text in this audit row; the
validated explanation itself is stored separately.

Privacy rule: if `dataset_id` points to `real`, provider must be local. The AI
gateway refuses hosted-provider calls containing real positions.

### 3.14 `classification_review_queue`

Human judgment queue for borderline or failed classifications.

| Column | Type | Key / constraint | Meaning |
| --- | --- | --- | --- |
| `review_id` | `TEXT` | PK | Example `rev_demo_001`. |
| `dataset_id` | `TEXT` | FK → `datasets.dataset_id` | Provenance. |
| `ticker` | `TEXT` | FK → `instruments.ticker` | Holding needing decision. |
| `status` | `TEXT` | CHECK enum | `open`, `resolved`, `dismissed`, `superseded`. |
| `reason` | `TEXT` | CHECK enum | `low_confidence`, `invalid_ai_output`, `ai_unavailable`, `ambiguous_instrument`, `rule_conflict`. |
| `current_bucket_id` | `TEXT` | NOT NULL | Usually `unclassified`. |
| `ai_suggestion_bucket_id` | `TEXT` | NULL | Null when AI unavailable/invalid. |
| `confidence` | `REAL` | NULL, 0–1 | AI-1 confidence when available. |
| `auto_accept_threshold` | `REAL` | NOT NULL, 0–1 | Threshold in effect, copied for audit. |
| `evidence_json` | `TEXT` | NOT NULL DEFAULT `'[]'` | Supporting evidence. |
| `counter_evidence_json` | `TEXT` | NOT NULL DEFAULT `'[]'` | Contrary evidence. |
| `ai_call_id` | `TEXT` | FK → `ai_calls.ai_call_id`, NULL | Source AI call. |
| `created_at` | `TEXT` | NOT NULL | UTC timestamp. |
| `resolved_at` | `TEXT` | NULL | Resolution timestamp. |
| `resolved_by_override_id` | `TEXT` | FK → `classification_overrides.override_id`, NULL | Winning override. |

Indexes: `(dataset_id, status, created_at)`, `ticker`.

### 3.15 `classification_overrides`

User decisions. An override always wins over rules and AI until changed or
expired according to configuration.

| Column | Type | Key / constraint | Meaning |
| --- | --- | --- | --- |
| `override_id` | `TEXT` | PK | Opaque row ID. |
| `dataset_id` | `TEXT` | FK → `datasets.dataset_id` | Provenance. |
| `ticker` | `TEXT` | FK → `instruments.ticker` | Overridden instrument. |
| `bucket_id` | `TEXT` | CHECK enum | Chosen bucket. |
| `reason` | `TEXT` | NOT NULL | Human reason. Required. |
| `previous_bucket_id` | `TEXT` | NULL | Bucket before override. |
| `previous_ai_bucket_id` | `TEXT` | NULL | AI suggestion before override. |
| `previous_ai_confidence` | `REAL` | NULL, 0–1 | AI confidence before override. |
| `remember_as_eval_label` | `INTEGER` | NOT NULL DEFAULT 1 | Boolean. Real labels stay local/gitignored. |
| `effective_from` | `TEXT` | NOT NULL | Timestamp. |
| `expires_at` | `TEXT` | NULL | Only when override persistence is set to expire. |
| `superseded_at` | `TEXT` | NULL | Set when a newer override replaces this one. |
| `created_at` | `TEXT` | NOT NULL | UTC timestamp. |

Indexes: `(dataset_id, ticker, superseded_at)`, `bucket_id`.

## 4. Phase 2+ tables

Some later-phase tables are named now so Phase 1 choices do not block later
work. Scorecards are the exception: Steps 8 and 9 implement their schemas
below.

| Table | Phase | Purpose | Key provenance / safety notes |
| --- | ---: | --- | --- |
| `prices` | 1–2 | Daily price cache by ticker/date/source. | Store source, fetched_at, as_of_date, TTL/expiry. Respect provider terms; never redistribute cached provider data. |
| `fundamentals` | 2 | XBRL facts and computed ratios. | Store filing accession, period, units, source. Ratios computed in code. |
| `filings` | 2 | Filing metadata and local text pointers. | SEC accession number, form type, filed date, period end. Form 20-F is the foreign-company annual report. |
| `filing_passages` | 2 | Chunked filing text for retrieval. | Passage ID is the citation target. Filing text is untrusted data, not instruction. |
| `passage_embeddings` | 2 | Vectors in sqlite-vec or equivalent. | Store embedding model/version; re-embed on model change. |
| `scorecards` | 2 | Append-only five-test durability results. | See Section 4.1; non-company funds return `not_applicable`. |
| `scorecard_explanations` | 2 | Immutable AI-10 explanations or template fallbacks for one scorecard. | See Section 4.2; keyed to `scorecard_id`, with audit and prompt metadata for AI output. |
| `scorecard_claims` | 2 | AI-3 extracted claims with citations. | Unverified claims are dropped before display. |
| `scenarios` / `scenario_shocks` / `stress_results` | 3 | Editable shock tables and deterministic impact results. | AI translates/challenges; engine computes. Shocks outside range are rejected. |
| `action_cards` / `card_decisions` | 4 | Flags/sized suggestions and approve/reject/defer journal. | Starts `sized_with_funding` with a suggested dollar amount and funding source; no trade execution table exists. Stale data blocks cards. |
| `watchlist_screens` / `watchlist_candidates` | 5 | Point-in-time screen runs by lane, intended bucket, gates, briefs, triggers, expiry. | No lookahead. Candidates may qualify for multiple lanes but are deduplicated under one primary lane. AI explains; gates compute. |
| `eval_datasets` / `eval_cases` / `eval_runs` / `eval_results` | All | Labeled cases, model/prompt runs, metrics, regressions. | Real-derived labels local/gitignored; committed fixtures synthetic/public. |
| `thesis_notes` | 2+ | User thesis and kill criteria per holding. | User-authored; local-only if it references real holdings. |

### 4.1 `scorecards` (Step 8)

One immutable row per deterministic scorecard computation. Recomputing adds a
new row; it never rewrites an earlier result.

| Column | Type | Key / constraint | Meaning |
| --- | --- | --- | --- |
| `scorecard_id` | `TEXT` | PK | Opaque ID; demo IDs use the `scr_demo_` prefix. |
| `dataset_id` | `TEXT` | FK → `datasets.dataset_id` | Dataset provenance. |
| `ticker` | `TEXT` | FK → `instruments.ticker` | Scored instrument. |
| `computed_at` | `TEXT` | NOT NULL | UTC computation timestamp. |
| `profile_version` | `INTEGER` | FK → `policy_profiles.profile_version` | Active profile used. |
| `policy_version` | `INTEGER` | NOT NULL | Policy version used for the result. |
| `computation_version` | `TEXT` | NOT NULL | Deterministic algorithm version. |
| `status` | `TEXT` | CHECK: `scored`, `data_gap`, `not_applicable` | Overall result state. |
| `score` | `REAL` | NULL or 0–100 | Weighted score; null when too few tests score. |
| `traffic_light` | `TEXT` | NULL or `green`, `amber`, `red` | Derived from configured score cutoffs. |
| `confidence` | `REAL` | 0–1 | Deterministic data-completeness measure, not a probability of return. |
| `confidence_inputs_json` | `TEXT` | Valid JSON | Factors, freshness budgets, and configured weights. |
| `provenance_json` | `TEXT` | Valid JSON | Source, dataset version, fundamentals fetched-at, price date, and periods used. |
| `tests_json` | `TEXT` | Valid JSON | Five test states, scores, inputs, periods, thresholds, and reasons. |
| `data_gaps_json` | `TEXT` | Valid JSON | Explicit missing-data and price-history gaps. |
| `result_json` | `TEXT` | Valid JSON | Complete API response body, including the scorecard ID. |

Updates and deletes are rejected by database triggers so scorecard history is
append-only.

### 4.2 `scorecard_explanation_versions` (Step 9)

Append-only explanation history for each immutable scorecard ID. AI explanations
are created on Explain or by the explicit "Prepare explanations" action;
preparation never runs on page load. Deterministic template summaries are stored
when the model or prompt is unavailable or output fails validation. A new model
or prompt version appends a replacement without rewriting older explanation
records. Recomputing creates a new scorecard ID.

| Column | Type | Key / constraint | Meaning |
| --- | --- | --- | --- |
| `explanation_id` | `TEXT` | PK | Unique immutable explanation version. |
| `scorecard_id` | `TEXT` | FK → `scorecards.scorecard_id` | The exact immutable scorecard explained. |
| `text` | `TEXT` | NOT NULL | Validated AI prose or deterministic template summary. |
| `source` | `TEXT` | CHECK: `ai`, `template` | Identifies how the text was produced. |
| `model` | `TEXT` | NULL for template; required for AI | Configured local model used for AI text. |
| `prompt_version` | `TEXT` | NULL for template; required for AI | Versioned prompt used for AI text. |
| `cited_fact_ids_json` | `TEXT` | Valid JSON | Computed scorecard fact IDs cited by the explanation. |
| `numbers_verified` | `INTEGER` | CHECK: `0`, `1` | Whether all displayed numeric claims passed validation. |
| `ai_call_id` | `TEXT` | FK → `ai_calls.ai_call_id`; NULL for template | Successful AI-call audit row, when applicable. |
| `ai_unavailable_reason` | `TEXT` | NULL when not applicable | Plain-English explanation for template fallback. |
| `fix_hint` | `TEXT` | NULL when not applicable | User-facing next step for an unavailable model or prompt. |
| `created_at` | `TEXT` | NOT NULL | UTC creation timestamp. |

Migration 009 created the original one-row table; migration 010 copied its
contents into the versioned table and added AI-10 metrics. Database triggers
reject updates and deletes.
The API returns the saved explanation with `scorecardId`, `text`, `source`,
nullable `model` and `promptVersion`, `citedFactIds`, `numbersVerified`,
`generatedAt`, `aiUnavailableReason`, `fixHint`, and `auditId`.

Cache tables are database tables with expiry columns, not Redis. Keel’s caches
are persistent, auditable data: prices, filings, embeddings, and fundamentals.
Redis is not used unless a later measured need or explicit learning goal changes
the decision.

## 5. Migrations, backups, and file layout

- Database file: `data/keel.db` locally, gitignored. Use WAL mode
  (`PRAGMA journal_mode = WAL`) and foreign keys on every connection.
- Migrations run from day one, in order, inside transactions where SQLite
  allows. Each migration has a version, name, and checksum recorded in a
  `schema_migrations` table.
- Never edit a shipped migration. Add a new one.
- Backups: automatic timestamped local backups under `data/backups/`, with
  retention from configuration. Backups contain real data if the database does;
  treat them as real data and never commit or publish them.
- Restore drill is part of testing: copy a backup to a temp location, open it,
  run integrity checks, and verify the latest snapshot reproduces.
- Demo deployment must not require the real database or real credentials. It
  uses the committed synthetic fixture or a bundled read-only demo database.
- Raw imports, snapshots, eval labels derived from real holdings, and local AI
  debug payloads live under gitignored paths.

Suggested `.gitignore` entries for data safety:

```gitignore
data/
*.db
*.db-wal
*.db-shm
.env.local
imports/
snapshots/
evals/local/
fixtures/local/
```

The exact paths belong in the repo hygiene docs, but the rule is fixed: if a
file could contain real positions, balances, account labels, exports, or labels
derived from them, it is gitignored and excluded from build artifacts.

## 6. Integrity checks Copilot should implement

1. Exactly one active `policy_profiles` row.
2. At most one current classification per `(dataset_id, ticker)`.
3. Drift components sum to `total_pp` within rounding tolerance.
4. Bucket weights in a snapshot sum to 100% within rounding tolerance, including
   `unclassified` and `cash`.
5. Every AI-written row has model, prompt version, and an `ai_calls` link or an
   explicit unavailable/template reason.
6. Non-local startup refuses any dataset with `source='real'`.
7. Re-importing the same file hash for the same dataset returns the existing
   import instead of duplicating positions.
8. Money columns are integers; percentage columns are percentage points.
9. Invalid AI output creates an `ai_calls` row with `schema_valid=0` and does
   not create a classification, claim, card, or brief.
