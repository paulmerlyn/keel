# Copilot instructions for Keel

You are helping Paul implement Keel in VS Code. Keel is a rules-based portfolio steward with AI-assisted classification,
evaluation, and recommendation features.

Current status: Paul declared the Definition of Ready gate passed on
December 30, 2026, after model evaluation (fast qwen3.5:9b, primary
gemma4:31b) and privacy-guardrail implementation and review. Phase 1
coding is authorized step by step; each step document in
docs/implementation/ defines its scope, and work beyond the current step
needs Paul's approval.

You may not have context from outside this repository. Work from the documents
in the repo. Do not rely on chat history, and do not write "as discussed"
without stating what was decided.

## Read before coding

Read the documents relevant to the task before proposing or editing code:

1. `README.md` — status, principles, stack, and privacy summary.
2. `AGENTS.md` — contributor rules, conventions, and handoff format.
3. `docs/adr/README.md` plus the ADRs for the area you are touching.
4. `docs/glossary.md` — plain-English meanings of finance, AI, and Keel terms.
5. `docs/runbook.md` — local/demo modes, guardrails, backup, publishing, and
   incident handling.
6. Feature, policy, parameter, API, data, AI-contract, and evaluation docs for
   the task, when they exist.

If a specification is missing or contradictory, stop and ask Paul. Do not invent
a decided requirement.

## Roles

- Paul owns decisions, final review, and any brokerage trades outside Keel.
- Copilot helps with implementation in the editor: code, tests, refactors, and
  explanations in place.
- Muse provides strategy, documentation, evaluation design, and code-base
  review. You do not need to coordinate with Muse directly; the repo documents
  are the shared record.

## Invariants you must not break

- Real portfolio data never leaves Paul's computer: no publishing, no commits,
  no fixtures, no prompts, no screenshots, no hosted-model calls with real
  positions.
- Non-local deployments serve dummy demo data only, labeled "Demo data."
  Missing or ambiguous deployment/provenance fails closed.
- No brokerage credentials, no account-aggregator import, no trade execution.
  Approving an action card records intent only.
- Deterministic code owns numbers. Never ask the model to calculate weights,
  scores, drift, ratios, stress impacts, or dollar amounts.
- AI output must match its schema. Reject invalid structured output; do not
  repair it by guessing missing fields.
- Extracted AI claims need supporting citations. Numbers in generated text must
  be checked against computed values.
- Stale data blocks action cards. Low-confidence classifications go to a review
  queue. Paul's override wins.
- The action queue starts as `sized_with_funding`: flag the issue, include a
  suggested dollar amount, and name the funding source, computed or selected
  by deterministic code, never by the AI.
- Safety invariants are not settings. Never add a switch that disables them.

## Stack boundaries

- TypeScript: product UI/API, domain logic, configuration, model orchestration,
  typed SQLite access, Phase 1 CSV import.
- Python from Phase 2: ingestion, XBRL, embeddings, retrieval, screening,
  evaluations, notebooks.
- Phase 1 is TypeScript-only; do not add a Python sidecar early.
- SQLite is a persistent local file with WAL and migrations. No in-memory real
  database, MongoDB, cloud database for real data, or Redis without a new ADR.
- Ollama is the model runtime. LM Studio is optional for Paul and must not
  become a dependency.
- Specific models are chosen by evaluations and set in configuration.

## Coding conventions

- U.S. spelling. Plain English in docs, comments, errors, and UI text. Define
  jargon at first use in documentation.
- Percentages are percentage points: `33.5` means 33.5 percent.
- Money is integer cents in storage/API payloads. No floating-point money math.
- Timestamps are ISO 8601. Duration names carry units, such as `_days`.
- JSON API fields are camelCase unless a contract says otherwise.
- Use the shared error shape:

```json
{
  "error": {
    "code": "CONFIG_VALIDATION",
    "message": "Configuration is invalid; nothing was applied.",
    "details": { "fields": [] }
  }
}
```

- Carry provenance on datasets and snapshots: `source: "real" | "demo"`, dataset
  identifier, and version.
- Record model, prompt version, confidence, evidence, and audit data for
  AI-written rows where required.

## No hard-coded tunables

Bucket weights and bands, caps, scoring weights, thresholds, stress defaults,
action-queue assertiveness and constraints, watchlist constraints, model
settings, freshness budgets, backup settings, and cache TTLs belong in the
parameter registry/configuration.

If you need a new tunable, add its registry entry and a test proving the setting
changes behavior. If you find a hard-coded threshold in business logic, flag it
instead of copying the pattern.

## Privacy in examples and tests

Use dummy data only. Invented round numbers and generic names such as "Example
Company A" are correct. Never use Paul's real holdings, tickers, balances,
weights, share counts, account labels, export filenames, or screenshots in code,
tests, fixtures, prompts, docs, commits, or comments.

Real imports, databases, backups, snapshots, environment files, model files, and
real-data evaluation sets belong in gitignored local paths.

## Tests and docs in the same change

- Update docs in the same pull request as behavior changes.
- Add tests for changed behavior, including failure paths: invalid schema,
  unsupported citation, stale data, AI unavailable, invalid configuration,
  guardrail refusal, and rollback.
- Prompt or model changes need an evaluation run with recorded results.
- Do not weaken tests or guardrails to make code pass. Report the conflict.

## Ask Paul before

- reversing or weakening an ADR or invariant;
- choosing a model, policy value, bucket band, cap, or assertiveness mode;
- adding a language, database, cache, data source, credential, hosted service,
  or deployment target;
- publishing the demo;
- deleting data, backups, models, or evaluation history; or
- guessing through an ambiguous product requirement.

## Handoff format

End each step with:

```markdown
## Handoff
- Step:
- Result: done | blocked | needs decision
- Files changed:
- Tests run:
- Docs updated:
- Decisions made:
- Decisions needed from Paul:
- Risks or follow-ups:
- Privacy check: dummy data only; no real values in code, fixtures, prompts, logs, or commits
```

Never claim a test, command, deployment, or evaluation passed unless it was run
and observed.
