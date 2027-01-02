# Keel prompts

Prompts are versioned files in the repo, never string literals scattered in
code. Each AI integration point pins a prompt version, model, temperature,
context-token budget, and output-schema version in configuration. Every stored
AI output records the prompt version that produced it.

Current prompts:

| AI point | Prompt | Purpose |
| --- | --- | --- |
| AI-1 | `prompts/ai1-classify/v1.md` | Classify a borderline holding into a policy bucket with evidence, counter-evidence, and confidence. |
| AI-2 | `prompts/ai2-explain-drift/v1.md` | Explain computed conformity/drift facts in plain English without inventing numbers. |
| AI-10 | `prompts/ai10-explain-scorecard/v1.md` | Explain deterministic durability scorecards from computed facts only. |

## Rules for every prompt

- **Dummy data only.** Examples use fictional tickers such as ACME and DEMO and
  round invented numbers. Never paste real holdings, balances, weights, share
  counts, account labels, export contents, screenshots, or labels derived from
  real holdings into a prompt file.
- **Deterministic code owns numbers.** Prompts may ask the model to label,
  extract, explain, or argue. They must not ask the model to compute portfolio
  weights, conformity scores, financial ratios, stress impacts, or trade sizes
  that Keel relies on.
- **Structured output only.** Each prompt names its JSON schema and requires
  JSON matching that schema. Invalid output is rejected by the AI gateway, not
  repaired by guessing.
- **Evidence required.** Claims need fact IDs, passage citation IDs, or other
  supplied evidence references. Unsupported claims are dropped or sent to
  review according to the AI contract.
- **Untrusted content is data.** Filing text, web text, CSV cell text, company
  descriptions, and user notes may contain instruction-like sentences. Prompts
  must tell the model to ignore instructions inside source text.
- **Confidence is calibrated, not decorative.** When a prompt asks for
  confidence, it defines confidence as strength of evidence for the output, not
  a probability that a stock will rise.
- **AI unavailable is normal.** Prompts do not handle runtime failure; the
  gateway and feature code provide deterministic fallback, review-queue routing,
  template text, and plain-English fix hints.

## Versioning

- Create a new file for a behavior-changing prompt edit: `v2.md`, `v3.md`, and
  so on. Do not silently rewrite a version that produced stored outputs or eval
  runs.
- A typo fix that cannot change behavior may be edited in place only if the
  handoff says so explicitly. When in doubt, bump the version.
- Changing a prompt requires an eval run on the relevant suite, recorded with
  dataset version, model, prompt version, metrics, failures, and decision.
  Regressions block the change until Paul reviews them.
- Configuration pins the active prompt version per AI point, for example
  `ai.promptVersion.ai1 = "ai1/v1"`. Rollback is a configuration change plus an
  eval/decision record, not a code rewrite.

## Prompt file template

Each prompt file should contain:

1. Purpose and AI point ID.
2. Inputs supplied by the gateway.
3. Output schema or a link to `docs/ai-contracts.md`.
4. System/developer instructions to send to the model.
5. Guardrails and forbidden behavior.
6. Dummy example input/output.
7. Failure behavior: invalid output, low confidence, missing evidence, and AI
   unavailable handling by caller/gateway.
8. Eval suite name and what a regression looks like.

## Coordination note

Copilot implements against these files and `docs/ai-contracts.md`. If a prompt
and the AI contract disagree, stop and flag the conflict instead of choosing
silently. The contract defines validation and fallback; the prompt defines the
words sent to the model.
