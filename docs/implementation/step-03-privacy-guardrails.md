# Step 3: Privacy guardrails

Status: authorized December 30, 2026. This is the last Definition of
Ready item. Phase 1 feature coding is still not authorized until this
step is reviewed and Paul says the gate has passed.

## Why

Keel's non-tunable safety invariant (ADR 0001): real portfolio data is
never published to a non-local deployment, never sent to a hosted model,
and never committed to the repository. The skeleton already validates
environment configuration, refuses `non_local + real`, shows a demo
banner, and renders a plain-English configuration-error page. This step
adds the remaining defense-in-depth layers before any real import exists.

## Scope

1. **Provenance types.** A dataset provenance type
   (`source: "real" | "demo"`, dataset ID, version) in `src/guardrails/`,
   with Zod validation. Missing or ambiguous provenance fails closed.
2. **Dummy fixture.** A synthetic demo portfolio fixture under
   `fixtures/demo/` with invented round numbers, provenance
   `source: "demo"`, loaded through the same code path a real dataset
   will use. No real tickers, balances, weights, or account labels.
3. **Runtime startup assertion.** On startup, if deployment is
   `non_local` and the configured dataset provenance is not `demo`,
   refuse to start with a plain-English error. Local + real is allowed
   by configuration but still has no real-data code path in this step.
4. **Build-time gate.** A script (for example
   `scripts/guardrails/check-deployment.ts`, wired as
   `npm run guardrails:check`) that fails with a nonzero exit when
   deployment is non-local and data source is not demo, or when either
   value is missing or invalid. It must be runnable in CI/CD before a
   build is published.
5. **Artifact scan.** A script that scans build output (`.next/` or a
   given directory) for real-data fingerprints: non-demo dataset IDs,
   account-number-like patterns, export filenames, and secret-like
   strings. Dummy fixture markers are allow-listed explicitly. The scan
   fails closed on any hit and prints file and reason, never the matched
   secret value.
6. **Repo hygiene.** Confirm `.gitignore` covers local data, imports,
   database files, backups, snapshots, env files, model files, and
   `eval-runs/`. Add a pre-commit check script
   (`npm run guardrails:precommit`) that rejects staged files matching
   those paths or containing secret-like patterns. Do not install git
   hooks without Paul's approval; provide the script and document how
   to wire it.
7. **Tests.** Unit tests for provenance validation, startup assertion
   (all four deployment/source combinations), build gate exit codes,
   artifact scan hits and clean output, and pre-commit rejection.
   Use synthetic canary strings only.

## Out of scope

- CSV import, database tables, portfolio features, classification.
- Any real data, real account labels, or real export filenames anywhere
  in code, fixtures, tests, prompts, or docs.
- Publishing or deploying anything. The dummy demo is published only
  after Phase 1 slice and guardrails pass, with Paul's approval.
- Changing the frozen OpenAPI contract.

## Done when

- All checks pass: lint, typecheck, test, build, eval:dry-run,
  `git diff --check`, plus the new guardrail scripts run clean on the
  demo configuration and fail on a simulated non-local + real
  configuration (report both observed results).
- README/runbook updated only where commands become real.
- Handoff in AGENTS.md format. Do not commit or push. Do not check the
  Definition of Ready box; Paul and Muse do that after review.
