# Step 2 — Candidate model evaluation (AI-1/AI-2 bake-off)

Status: authorized by Paul on December 30, 2026 as a Definition of Ready
item. This step evaluates candidate local models and configures the winners.
It does **not** declare the full Definition of Ready gate passed and does not
authorize Phase 1 feature coding. Privacy guardrails remain a separate
remaining gate item.

## Why this step exists

Keel's Phase 1 AI work is AI-1 (bucket classification) and AI-2 (drift
explanation). The exact models must earn their place on Keel's own labeled
cases, on Paul's M1 Max with 32 GB RAM, rather than being picked from public
benchmarks (decision A4). The synthetic label sets already exist in `evals/`
(AI-1: 30 cases, 20 dev / 10 held out; AI-2: 20 cases, 14 dev / 6 held out),
and the skeleton's eval runner already validates them without a model.

## Candidate shortlist

Two candidates per role, one Qwen-class and one Gemma-class, matching the
size classes in `keel.config.yaml`. Sizes are approximate Q4 downloads from
the Ollama library as checked December 30, 2026; verify the exact tag and
size at download time and record what was actually pulled.

| Role | Candidate | Ollama tag | Approx. download |
| --- | --- | --- | --- |
| Fast (9B–12B class) | Qwen 3.5 9B | `qwen3.5:9b` | ~6.6 GB |
| Fast (9B–12B class) | Gemma 4 12B | `gemma4:12b` | ~7.7–8.0 GB |
| Primary (27B–31B class) | Qwen 3.8 27B | `qwen3.8:27b` | ~18–19 GB |
| Primary (27B–31B class) | Gemma 4 31B | `gemma4:31b` | ~19–20 GB |

Total if all four are kept: roughly 52–55 GB. Paul had about 95 GB free after
the December 26 cleanup, so this fits, but check free disk before downloading
and delete losers deliberately after the decision.

The embedding model (`ai.model.embedder`) is **not** settled in this step.
Embeddings serve AI-9 retrieval in Phase 2; choosing one now, without a
labeled retrieval set, would be guessing. It stays a placeholder until the
Phase 2 retrieval evaluation exists.

## Ground rules

- Ollama is the runtime. LM Studio is an optional learning sandbox and must
  not become a dependency.
- Synthetic eval data only. No real holdings, balances, weights, account
  labels, or labels derived from them enter prompts, reports, or the repo.
- Freeze before running: dataset version, prompt versions (`ai1/v2`,
  `ai2/v2` after the December 30, 2026 dev-driven revision below),
  temperature (classification 0.2, explanation 0.3 from
  `keel.config.yaml`), context budget (32,768 tokens), and scoring rubric.
  Identical inputs and settings for every candidate.
- Tune nothing on held-out cases. Dev cases may be inspected to debug the
  harness; held-out results are reported for model choice.
- Do not weaken labels or thresholds to make a model pass. Thresholds in
  `docs/evaluation.md` are proposals until Paul approves them after seeing
  first results.
- Run candidates sequentially. Large models run one at a time; do not load
  two primary-class models at once on 32 GB.
- Do not commit or push before Muse reviews the results and Paul chooses
  the winners. Paul chooses; the harness only measures.

## Part A — Extend the eval runner (Copilot)

Extend `scripts/evals/` so the runner can call a local Ollama model and
score AI-1/AI-2 outputs. This is evaluation tooling, not Phase 1 feature
coding: no portfolio features, no CSV import, no database, no UI.

Requirements:

1. Keep `npm run eval:dry-run` exactly as it is: model-free validation.
2. Add a live mode, for example
   `npm run eval:run -- --model qwen3.5:9b --split dev`, that:
   - sends each case input with the pinned prompt's system instructions to
     Ollama's local API (`http://localhost:11434`), requesting JSON output
     with thinking/reasoning traces disabled where the model supports it
     (observed December 30, 2026: `qwen3.5:9b` otherwise emits a long
     visible thinking trace before answering, which would break JSON
     parsing and inflate latency);
   - validates each reply against the AI-1/AI-2 output schema with Zod,
     rejecting invalid output rather than repairing it;
   - scores AI-1: exact expected-bucket agreement, acceptable-bucket
     agreement, per-bucket precision/recall, confusion list, review-flag
     correctness, schema-valid rate, evidence fact-ID validity, confidence
     vs correctness;
   - scores AI-2: schema validity, cited fact-ID validity, every number in
     `text` matching a supplied fact, required-fact coverage,
     violation/stale-data mention completeness, percentage-point language,
     no trade recommendation;
   - records per-case latency and reports median/total per suite;
   - writes a run report (JSON plus a short Markdown summary) under a
     gitignored local path such as `eval-runs/`, named with model, split,
     dataset version, and timestamp;
   - exits nonzero on harness errors, but a model scoring poorly is a
     result, not a harness error.
3. Unit-test the scoring code with recorded/stub model outputs so CI stays
   deterministic and model-free. Live runs are local only.
4. Update `evals/README.md` and `docs/runbook.md` with the live-run command
   and report location. Keep the dataset-version-aware runner note from
   Step 1 feedback.
5. Preserve existing uncommitted work. The repository has many staged files
   and separate README edits; leave staging and unrelated edits untouched.
   Stop only for unknown changes that conflict with this step.
6. Run and report: `npm run lint`, `npm run typecheck`, `npm test`,
   `npm run build`, `npm run eval:dry-run`, `git diff --check`.
   Do not commit or push.

## Part B — Install Ollama and download candidates (Paul, guided)

1. Install Ollama from the official site or Homebrew; record `ollama --version`.
2. Check free disk (`df -h ~`) before downloading.
3. Pull candidates one at a time, fast pair first:
   `ollama pull qwen3.5:9b`, `ollama pull gemma4:12b`, then
   `ollama pull qwen3.8:27b`, `ollama pull gemma4:31b`.
   Record exact tags and sizes from `ollama list`.
4. Smoke-test each with one trivial prompt before running evals.

## Part C — Run the bake-off (Paul + Muse review)

1. For each candidate, run dev split first to verify the harness end to end.
2. Then run held-out split once per candidate with frozen settings. Do not
   re-run held-out repeatedly to shop for a better score; if a harness bug
   invalidates a run, record why and re-run all candidates.
3. Note memory behavior on the M1 Max: load time, whether the machine swaps
   or slows noticeably, and median latency per case.
4. Paul spot-checks sample AI-2 explanations for clarity and honest
   percentage-point language, and every AI-1 disagreement.
5. Muse reviews the four reports against `docs/evaluation.md`, flags any
   speculative-tail → quality errors without a review flag, invented
   numbers, or schema failures, and recommends a fast and a primary winner.
6. Paul chooses. Record the decision with date and scores in
   `docs/evaluation.md`, set `ai.model.primary` and `ai.model.fast` in
   `keel.config.yaml` to the exact Ollama tags, and check the Definition of
   Ready model item in `docs/README.md` (embedder explicitly deferred to
   Phase 2). Delete or retain losing downloads deliberately.

## Done looks like

- Live eval mode exists, is unit-tested with stub outputs, and dry-run is
  unchanged.
- All four candidates have dev + held-out reports from identical frozen
  settings, with latency and memory notes.
- Paul has chosen fast and primary winners; config and evaluation docs record
  the exact tags, scores, and date.
- No real data anywhere in prompts, reports, or commits; nothing committed
  or pushed before review.
- The full Definition of Ready gate still has not passed: privacy guardrails
  remain, and Phase 1 feature coding is not authorized by this step.

## Paste-ready Copilot task (Part A)

```text
Read docs/implementation/step-02-model-evaluation.md and implement Part A
only: extend scripts/evals/ with a live Ollama eval mode for the AI-1 and
AI-2 synthetic datasets, with Zod schema validation, the scoring listed in
the step document, per-case latency, and JSON + Markdown run reports under
a gitignored eval-runs/ path. Keep npm run eval:dry-run unchanged and
model-free. Unit-test scoring with stub model outputs; do not download
models, do not call a hosted model, and do not add portfolio features, CSV
import, database code, or UI. Preserve all existing staged and uncommitted
work; leave staging untouched. Update evals/README.md and docs/runbook.md.
Run npm run lint, npm run typecheck, npm test, npm run build,
npm run eval:dry-run, and git diff --check, and report observed results.
Do not commit or push. End with the AGENTS.md handoff format.
```

## Dev-driven revision, December 30, 2026

Fast-pair dev runs under prompt v1 / AI-2 labels v1 found: Qwen 9B called
all fits-preference cases quality-expensive; both fast models under-flagged
review; and both derived headroom numbers that were not supplied facts,
citing invented fact IDs. Before primary or held-out runs, Paul chose a
trailing P/E ceiling of 25 for fits-preference
(`classification.fitsPreferenceMaxPe`). Prompt v2 encodes that boundary,
stronger review flagging, a ban on derived numbers, and citation of supplied
fact IDs only. AI-2 labels v2 supply `tail_distance_pp` as a fact in every
case. All candidates re-run dev under v2; held-out runs once per candidate
under v2. V1 dev reports remain as records and do not count toward choice.
