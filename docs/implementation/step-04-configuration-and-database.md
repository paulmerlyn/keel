# Step 4: Configuration layer and database foundation (Phase 1)

Status: authorized December 30, 2026. Paul declared the Definition of
Ready gate passed. This is the first Phase 1 step: the foundation the
bucket-conformity slice stands on. CSV import is Step 5; conformity
engine and dashboard follow.

## Why first

Everything Paul might tune must be configuration, not code (his explicit
requirement). The parameter registry in `docs/parameters.md` and seed
values in `keel.config.yaml` are currently documents. This step encodes
the registry once in code, validates the seed config against it, and
creates the persistent SQLite store with migrations. No portfolio
features yet; no real data.

## Scope

1. **Parameter registry in code** (`src/config/registry.ts`): every
   parameter in `docs/parameters.md` with key, type, unit, default,
   allowed range or enum values, and description. Allowed ranges are
   registry metadata (for example bucket target/min/max allowed values
   0-100, decided December 29, 2026), encoded once here.
2. **Config loading and validation** (`src/config/`): load
   `keel.config.yaml`, validate with Zod schemas generated or derived
   from the registry, apply cross-checks (bucket targets sum to 100,
   min <= target <= max per bucket, scorecard weights sum to 100,
   conformity weights present). Invalid config fails with plain-English
   errors naming the parameter and the rule. A seed-consistency test
   proves the committed `keel.config.yaml` validates against the
   registry with zero errors.
3. **SQLite foundation** (`src/db/`): persistent file database
   (default `data/keel.db`, gitignored), WAL mode, migration runner
   with numbered migrations from day one. First migration creates the
   Phase 1 tables from `docs/data-dictionary.md` (accounts, securities,
   snapshots, positions, classifications, policy profiles, config
   versions/audit, ai_calls as specified). Money as integer cents;
   share price as integer microdollars per the data dictionary.
   Account numbers are never stored raw: `source_ref_hash` salted hash
   only.
4. **Config persistence**: seed the validated config as profile v1 in
   SQLite on first run; config reads come from the database thereafter,
   with version and audit rows. Preview-before-apply and rollback are
   API/UI work for a later step; this step provides the storage and
   validation functions they will call.
5. **Demo mode**: with `KEEL_DATA_SOURCE=demo`, the database is either
   in-memory or a separate demo file seeded only from
   `fixtures/demo/`; provenance assertion from Step 3 still runs.
   Non-local deployment remains demo-only, fail closed.
6. **Tests**: registry completeness against `docs/parameters.md` keys
   (a test that fails when a documented parameter is missing from the
   registry), seed-config validation, cross-check failures, migration
   idempotence on a temporary database, demo seeding, and provenance
   refusal paths. Synthetic data only.

## Decisions already made (do not re-litigate)

- Balanced bucket preset is profile v1; single-name cap 5% with cash,
  gold, ETF, and mutual-fund exemptions; bucket allowed values 0-100
  with current bands unchanged.
- Action queue default `sized_with_funding`; watchlist bucket-specific
  lanes; `classification.fitsPreferenceMaxPe: 25`.
- Models: fast `qwen3.5:9b`, primary `gemma4:31b`, embedder deferred.
  (Revised January 1, 2027: fast is `gemma4:12b`. See
  `docs/evaluation.md` section 11.)
- TypeScript only in Phase 1. No Python, Redis, MongoDB, or cloud
  database. No brokerage credentials. Keel never trades.

## Out of scope

- CSV import (Step 5), conformity scoring, dashboard UI beyond the
  existing shell, AI classification calls, settings UI.
- Any real portfolio data in code, fixtures, tests, or docs.
- Changing the frozen OpenAPI contract. If an endpoint is needed,
  implement the frozen shape exactly.
- Committing or pushing before Muse reviews.

## Done when

- Lint, typecheck, test, build, eval:dry-run, guardrails checks, and
  `git diff --check` pass; report observed results.
- The app starts in demo mode, seeds profile v1, and health still
  returns the frozen shape.
- README/runbook updated only where commands become real.
- Handoff in AGENTS.md format. Paul and Muse review before Step 5.
