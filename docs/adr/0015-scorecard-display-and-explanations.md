# ADR 0015: Scorecard display and explanations

- Status: Accepted
- Date: 2027-01-02
- Deciders: Paul

## Context

Step 8 stores deterministic scorecards, but the Holdings page needs to show
latest results, honest gaps, provenance, and optional plain-English
explanations. The display must not make a request for each holding on page load,
and it must remain useful when Ollama is unavailable.

## Decision

The Holdings page loads all latest scorecards and saved explanations in one
server-side database query. When Paul selects **Compute durability scorecards**,
the browser runs a sequential loop over the existing `POST /api/v1/scorecards`
operation and reports progress; no new bulk-compute endpoint is added.

`GET /api/v1/scorecards` returns the active dataset provenance and one latest
scorecard per ticker, including its saved explanation or `null`.
`POST /api/v1/scorecards/{ticker}/explanation` creates or returns an explanation
for that ticker's latest scorecard. AI-10 uses only computed scorecard facts,
validates the JSON shape, cited fact IDs, prose rules, and every number, retries
invalid output once, then stores a deterministic template fallback. A saved
explanation is attached to its immutable scorecard ID; recomputation creates a
new scorecard ID and does not reuse the old explanation.

Revise the OpenAPI contract to 1.5.0. Group refresh details by outcome, keeping
foreign-filer partial evidence separate from other data gaps.

## Consequences

The list route avoids per-holding page-load requests while computation remains
explicit and incremental. Explanations are created only on request and are
audited in `ai_calls`; template text keeps the page usable without a model.
Scorecards and their explanations remain append-only. The exact schemas are in
`docs/api/openapi.yaml`; prompt `ai10/v1` is in
`prompts/ai10-explain-scorecard/v1.md`.

## Alternatives considered

- A bulk-compute endpoint was not needed for this step; the specified existing
  POST operation can be called sequentially after explicit user action.
- Automatic explanations for every holding were rejected because they would
  make unnecessary model calls and delay the page.
- Updating an explanation after recomputation was rejected because it would
  attach text to facts from a different immutable scorecard.
