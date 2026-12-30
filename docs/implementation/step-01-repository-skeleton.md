# Step 1: Repository skeleton and eval runner

Status: authorized by Paul on December 29, 2026 as a Definition of Ready
item. This authorization covers the skeleton and eval runner only; it does
not declare the full Definition of Ready gate passed and does not authorize
Phase 1 feature coding.
This step creates the TypeScript skeleton only. It does not implement bucket
conformity, CSV import, classification, or any real-data path.

## Why this step exists

The Definition of Ready requires a repository skeleton before Phase 1 feature
coding, and model evaluation needs a reproducible runner before Ollama models
are downloaded. The skeleton proves the toolchain, folder boundaries, test
command, health endpoint, dummy-data provenance, fail-closed environment
check, and eval dataset loading. Everything else waits.

## Paste-ready Copilot task

Copy the block below into Copilot Chat in VS Code with the Keel repository
open. Review Copilot's plan before accepting file changes.

```text
Read AGENTS.md, README.md, docs/README.md, docs/trd.md, docs/runbook.md,
docs/evaluation.md, evals/README.md, and .github/muse-instructions.md first.

Create the Keel repository skeleton only. Do not implement portfolio
features, CSV import, bucket conformity, classification logic, database
tables, or real-data handling in this step.

Before changing files, report: git status, Node version, npm version, and
whether package.json already exists. Preserve all existing documentation,
prompts, eval datasets, keel.config.yaml, and .gitignore rules. If the working
tree has unrelated changes, stop and ask me instead of overwriting them.

Use npm as the package manager. Create a Next.js App Router application in
TypeScript with Tailwind CSS, ESLint, Vitest, and Zod. Use the current stable
versions npm resolves, commit the lockfile, and record the Node version in
package.json engines and .nvmrc. Do not add Python, Redis, MongoDB, a hosted
database, brokerage credentials, or a trade path.

Create this structure, adapting only where Next.js requires it:
- src/app/ with a minimal home page and src/app/api/v1/health/route.ts
- src/domain/ for deterministic portfolio logic (empty placeholder modules
  with README-level comments only)
- src/config/ for the future parameter registry and environment validation
- src/ai/ for the future model gateway (no provider calls yet)
- src/db/ for the future SQLite layer (no database file, no tables yet)
- src/guardrails/ for provenance and deployment checks
- tests/ for Vitest tests
- scripts/evals/ for the eval runner
- fixtures/demo/ for the future synthetic dummy portfolio

Implement only these behaviors:
1. Environment validation with Zod. KEEL_DEPLOYMENT must be "local" or
   "non_local"; KEEL_DATA_SOURCE must be "real" or "demo". Missing or invalid
   values fail closed with a plain-English error. non_local + real is refused.
   non_local + demo and local + demo are allowed; local + real is allowed by
   configuration but no real-data code path exists in this step.
2. GET /api/v1/health follows the frozen OpenAPI Health schema exactly:
   required status, deployment (local or non_local), dataSource, and
   checkedAt; optional datasetId and version. Do not invent a separate
   provenance field. It must not read portfolio data. Errors use the frozen
   ErrorResponse shape from docs/api/openapi.yaml.
3. The home page shows "Keel", the repository one-liner, and a persistent
   "Demo data" banner when KEEL_DATA_SOURCE=demo. It shows no portfolio
   numbers.
4. Eval runner scripts that load evals/ai1-classification-v1.jsonl and
   evals/ai2-explanation-v1.jsonl, validate every row's shape, report case
   counts by split, and exit nonzero on malformed data. Add a --dry-run mode
   that needs no model. Do not call Ollama or any hosted model in this step.
5. npm scripts: dev, build, start, lint, typecheck, test, eval:dry-run.
6. Tests for environment validation (including non_local + real refusal),
   health response shape, demo banner logic, and eval dataset loading.
7. .env.example with dummy values only. Confirm .env, local data, database
   files, imports, backups, and model files remain gitignored.

Update README.md and docs/runbook.md only where commands become real. Do not
mark the Definition of Ready skeleton box checked; Paul and Muse do that
after review.

Run and report: npm run lint, npm run typecheck, npm test, npm run build,
and npm run eval:dry-run. Do not claim a command passed unless you ran it.

End with the handoff format in AGENTS.md. Use dummy data only. If a choice
would change architecture, policy, privacy behavior, or dependencies beyond
the list above, stop and ask me.
```

## What done looks like

- `npm run dev` starts Keel locally; the home page and health endpoint respond.
- With demo settings, the banner says "Demo data" and no portfolio numbers show.
- `non_local` + `real` configuration is refused before portfolio data can serve.
- Lint, typecheck, tests, build, and eval dry-run all pass.
- Eval dry-run reports 30 AI-1 cases and 20 AI-2 cases with dev/held-out splits.
- No database file, real import, model download, or portfolio feature exists yet.
- Existing docs, prompts, evals, config, and `.gitignore` protections survive.

## Review checkpoint

When Copilot finishes, Paul sends Muse the handoff and any failures. Muse
reviews the skeleton against the TRD, ADRs, frozen API error shape, and privacy
invariants before the Definition of Ready skeleton box is checked. Guardrail
implementation/testing and model evaluation remain separate steps.
