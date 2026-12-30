# Keel evaluation datasets

Status: AI-1 and AI-2 labels defined December 29, 2026. Candidate models have
not yet been evaluated.

All cases are synthetic. Tickers, companies, facts, weights, and snapshots are
invented. Real holdings and labels derived from them must never be added here.

## Files

- `ai1-classification-v1.jsonl` — 30 bucket-classification cases, five per
  bucket including `unclassified`. Each row has the exact AI-1 input shape and
  a label: expected bucket, acceptable alternatives for genuinely borderline
  cases, whether review is required, and a minimum-confidence expectation
  where the case is clear.
- `ai2-explanation-v1.jsonl` — 20 conformity/drift explanation cases. Each row
  has computed dummy facts and a label: fact IDs that must be cited, whether a
  violation or stale data must be mentioned, and forbidden behavior.

Rows are split into `dev` and `held_out`. Tune prompts on `dev`; report
`held_out` for model choice. Changing a label creates a new dataset version;
do not quietly edit labels to make a model pass.

The current skeleton eval runner validates the frozen v1 filenames, total case
counts, split counts, and dataset version. When AI-1 or AI-2 labels v2 are
introduced, update the runner to select expectations by dataset version (and
support the new version's file/schema as needed). Do not overwrite v1
expectations or assume v2 has the same counts or splits.

## Running local Ollama evaluations

`npm run eval:dry-run` remains model-free and validates only the dataset files.
For a live local run, start Ollama yourself and run one candidate at a time:

```sh
npm run eval:run -- --model qwen3.5:9b --split dev
npm run eval:run -- --model qwen3.5:9b --split held_out
```

The live runner sends synthetic case inputs and the pinned `ai1/v1` and
`ai2/v1` system instructions to `http://localhost:11434` using JSON output,
temperature 0.2 for AI-1, temperature 0.3 for AI-2, and a 32,768-token context
setting. `--split` accepts `dev`, `held_out`, or `all`. It does not download or
start a model. It never calls a hosted provider.

Each run validates the AI-1/AI-2 response schemas and scores the measures
listed above. A low score is recorded as a result and does not itself make the
runner exit nonzero; connection, dataset, report, or harness errors do. Per-
case latency, suite median and total latency, raw output, validation failures,
metrics, model, split, prompt versions, and frozen settings are recorded in a
JSON report and a short Markdown summary under `eval-runs/`. That directory is
gitignored and must remain local. Do not commit run reports.

## Scoring

AI-1: exact expected-bucket agreement, acceptable-bucket agreement,
per-bucket precision/recall, confusion matrix, review-flag correctness,
schema-valid rate, evidence fact-ID validity, and confidence calibration.
A speculative-tail case classified into a quality bucket without a review
flag is a serious error even if overall agreement looks good.

AI-2: schema validity, cited fact-ID validity, every number in text matching
a supplied fact, required-fact coverage, violation/stale-data mention
completeness, correct percentage-point language, and absence of trade
recommendations. Displayed numbers must be 100% verified; unverified drafts
are rejected, regenerated once, or replaced by template text.

Thresholds in `docs/evaluation.md` remain proposals until Paul approves them
after seeing first results. Safety invariants are not proposals.
