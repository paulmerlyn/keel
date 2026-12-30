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
- `ai2-explanation-v2.jsonl` (current; v1 retained as record) — same 20 cases with `tail_distance_pp` supplied as a fact, added December 30, 2026 after dev runs showed models deriving headroom. Original v1 file: `ai2-explanation-v1.jsonl` — 20 conformity/drift explanation cases. Each row
  has computed dummy facts and a label: fact IDs that must be cited, whether a
  violation or stale data must be mentioned, and forbidden behavior.

Rows are split into `dev` and `held_out`. Tune prompts on `dev`; report
`held_out` for model choice. Changing a label creates a new dataset version;
do not quietly edit labels to make a model pass.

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

For the December 30, 2026 dev-driven revision, live runs use prompt files
`prompts/ai1-classify/v2.md` and `prompts/ai2-explain-drift/v2.md`, with prompt
versions `ai1/v2` and `ai2/v2`. AI-1 remains on `ai1-labels-v1`; AI-2 uses
`ai2-labels-v2` from `ai2-explanation-v2.jsonl`. Both suites retain 30/20
case totals and the existing dev/held-out split counts.
