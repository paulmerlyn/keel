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
