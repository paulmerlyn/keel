# AGENTS.md

Instructions for AI coding assistants and other automated contributors working
in the Keel repository. This file is self-contained: do not rely on chat
history. If this file conflicts with an accepted ADR, stop and ask Paul.

## What Keel is

Keel is a rules-based portfolio steward with AI-assisted classification, evaluation, and recommendation features. It
checks a portfolio against policy buckets and caps, explains drift, tests
whether earnings look durable, runs stress tests, prepares sized, funded action
cards with suggested dollar amounts and funding sources, and screens bucket-specific watchlist lanes, each with its own gates and quota.

Current status: Paul declared the Definition of Ready gate passed on
December 30, 2026, after model evaluation (fast gemma4:12b since January 1,
2027, primary gemma4:31b) and privacy-guardrail implementation and review.
Phase 1 coding is authorized step by step; each step document in
docs/implementation/ defines its scope, and work beyond the current step
needs Paul's approval. Steps 1-7 are implemented and committed; the next
step is prepared separately by Paul and Muse.

## Read first

Before changing code or docs, read the relevant documents in this order:

1. `docs/agent-state.md` for where work stands, settled decisions, and
   deferred items. It is the fastest way to get oriented. A sync'ed version of this file should be maintained between `docs/agent-state.md` and a file in Copilot's memory store, which is outside the repo: `~/Library/Application Support/Code/User/workspaceStorage/eb0f69f4.../GitHub.copilot-chat/memory-tool/memories/repo/keel-state.md`
2. `README.md` for status, principles, stack, and privacy summary.
3. `docs/adr/README.md` and the ADRs that touch your task.
4. `docs/glossary.md` for plain-English term meanings.
5. `docs/runbook.md` for modes, guardrails, backup, publishing, and incidents.
6. The feature, policy, parameter, API, data, AI-contract, and evaluation docs
   for the area you are changing, when they exist.

If a needed document does not exist yet, say so in your handoff. Do not invent a
specification and present it as decided.

## Roles

- **Paul** owns all decisions, the code, final review, and any trades at the
  brokerage outside Keel.
- **Copilot in VS Code** helps with implementation inside the editor:
  boilerplate, tests, refactors, and explaining code in place.
- **Muse** provides strategy, documentation, evaluation design, and code-base
  review against the documents.

Copilot may not have awareness of Muse or of conversations outside the repo.
Write code, comments, commits, and handoffs so they make sense from the
repository alone. Do not write "as discussed" without stating what was decided.

## Non-negotiable invariants

These are safety rules, not preferences or settings:

1. Real portfolio data is never published to a non-local deployment, committed
   to the repo, put in fixtures or prompts, or sent to a hosted model.
2. Non-local deployments serve dummy demo data only, labeled "Demo data."
   Missing or ambiguous deployment or provenance information fails closed.
3. Keel has no brokerage credentials, no account-aggregator import, and no
   trade-execution path.
4. Deterministic code owns numbers. The model never does portfolio arithmetic,
   financial-ratio arithmetic, or stress-test arithmetic.
5. AI claims need evidence. Extracted claims need supporting citations; numbers
   in generated text are checked against computed values; invalid structured
   output is rejected, not repaired by guessing.
6. Stale data blocks action cards. Low-confidence AI output goes to review.
   Paul's override wins and is remembered with its reason.
7. The action queue starts in `sized_with_funding` mode (A2 revised
   December 29, 2026): cards include a suggested dollar amount and named
   funding source, computed or selected by deterministic code.
8. Safety invariants cannot be made tunable. Do not add a setting that disables
   them.
9. Any browser/UI check by an implementation model runs in demo configuration only. Verify KEEL_DATA_SOURCE=demo before starting a server for inspection; never render the real-data app into model-visible output.

## Architecture boundaries

- TypeScript owns the product: UI, API, domain logic, configuration, model
  orchestration, typed SQLite access, and Phase 1 CSV import.
- Python owns the AI/data lab from Phase 2: ingestion, XBRL, embeddings,
  retrieval, screening, evaluations, and notebooks.
- Phase 1 is TypeScript-only. Do not add a Python sidecar early without Paul's
  approval.
- SQLite is a persistent local file with WAL, migrations, and local backups.
  Do not use in-memory SQLite for real data, MongoDB, a cloud database for real
  data, or Redis without a new ADR.
- Ollama is the model runtime. LM Studio is optional for Paul's learning and
  must not become a Keel dependency.
- Model choice is configuration plus evaluation, never a hard-coded product
  assumption.

## Conventions

- Use U.S. spelling and plain English. Define jargon at first use in docs.
- Percentages are percentage points: `33.5` means 33.5 percent, never `0.335`,
  unless a field name and schema explicitly say ratio.
- Money is integer cents in storage and API payloads, with a display string
  where the API contract requires one. Do not use floating-point money math.
- Timestamps are ISO 8601 strings. Dates that are not timestamps must be named
  and documented as dates.
- Durations carry units in names, such as `_days` or `_weeks`; ratios are
  unitless and named as ratios where confusion is possible.
- API fields are camelCase JSON unless a contract says otherwise.
- Errors use one shape everywhere:

```json
{
  "error": {
    "code": "STALE_DATA",
    "message": "Prices are older than their freshness budget; action cards are blocked.",
    "details": { "dataset": "prices", "budgetDays": 1 }
  }
}
```

`code` is machine-readable and stable. `message` is plain English for Paul.
`details` contains structured facts, never real portfolio values in shared logs
or examples.

- Every dataset and snapshot carries provenance: `source: "real" | "demo"`,
  dataset identifier, and version.
- Every AI-written row records model, prompt version, confidence, evidence
  links, and audit identifier where the schema requires them.

## Configuration rule

Anything Paul might tune belongs in the parameter registry and configuration,
not in code. That includes bucket weights and bands, caps, conformity scoring
weights, classification thresholds, scorecard weights and cutoffs, stress-test
defaults, action-queue assertiveness and constraints, watchlist addition and
removal constraints, model settings, freshness budgets, backup settings, and
cache TTLs.

Do not hard-code tunable thresholds in business logic. A new tunable needs a
registry entry with name, group, type, default, allowed range, unit, effect,
consuming feature, and a test proving that changing it changes behavior. A
parameter with no consumer is a defect. A hard-coded threshold that should be a
parameter is also a defect.

Configuration changes are previewed before apply, validated with field-level
errors, audited, and rollback-capable. Applying a policy change changes the
yardstick, not the holdings.

## Data and privacy rules for contributors

- Use dummy data only in code, tests, fixtures, prompts, docs, screenshots,
  commit messages, issues, and handoffs.
- Never copy real tickers from Paul's holdings, balances, weights, share counts,
  account labels, export filenames, or screenshots into the repo.
- Dummy examples should be obviously invented, with round numbers and generic
  names such as "Example Company A."
- Real imports, database files, backups, snapshots, environment files, model
  files, and real-data evaluation sets stay in gitignored local paths.
- If you suspect real data entered an artifact, stop, do not publish or merge,
  and follow the incident section in `docs/runbook.md`.

## Tests and documentation

- Behavior changes and documentation changes land in the same pull request.
- Add or update tests for the behavior you change. Guardrail, schema,
  configuration, freshness, AI-unavailable, and numeric-fidelity paths need
  explicit tests, not only happy paths.
- Prompt or model changes require an evaluation run and a recorded result.
- ADR changes are append-only. A reversal needs a new ADR approved by Paul.
- Do not weaken a test, guardrail, or acceptance criterion to make a change pass.
  Report the conflict and ask Paul.

## Ask Paul before deciding

Ask Paul, and wait for the decision, before:

- changing an ADR or safety invariant;
- choosing or swapping a production model;
- changing policy values, bucket bands, caps, or action-queue assertiveness;
- adding a data source, credential, hosted service, language, database, cache,
  or deployment target;
- publishing the demo or changing what the demo serves;
- deleting data, backups, models, or evaluation history; or
- interpreting an ambiguous requirement in a way that changes product behavior.

Small implementation choices inside an accepted specification do not need a
meeting. State the choice in the handoff.

## Step handoff format

End each implementation step with this handoff, in the pull request or message
to Paul:

```markdown
## Handoff

- Step: <what was attempted>
- Result: done | blocked | needs decision
- Files changed: <paths>
- Tests run: <commands and outcomes, or "not run" with reason>
- Docs updated: <paths, or why none were needed>
- Decisions made: <small implementation choices>
- Decisions needed from Paul: <questions, or "none">
- Risks or follow-ups: <anything Muse or Paul should review>
- Privacy check: dummy data only; no real values in code, fixtures, prompts, logs, or commits
```

Do not claim a command, test, deployment, or evaluation passed unless it was
actually run and observed.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
