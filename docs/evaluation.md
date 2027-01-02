# Keel evaluation plan

Status: reviewed by Paul on December 29, 2026. AI-1/AI-2 labels are defined in `evals/`; candidate models have not yet been evaluated. This document defines how Keel measures AI
quality before trusting it. Thresholds marked **proposal** require Paul’s
approval before they become merge gates. Safety invariants are not proposals:
real data stays local, invalid AI output is rejected, unsupported claims are
dropped, and numbers in AI text are verified or the text is not shown.

All committed examples and fixtures use fictional tickers and dummy data. Real
holdings, balances, weights, account labels, and labels derived from them stay
local and gitignored.

## 1. Why evaluation exists

An eval is a measured test of model behavior against known answers. It answers
“did this prompt/model change help?” with numbers instead of vibes.

Example: AI-1 classifies 50 labeled dummy/public holdings and agrees with the
labels on 46. Agreement is 92%. The confusion view then asks which four were
wrong and in which direction. A speculative holding filed as quality is worse
than the reverse, because risk hides in the core bucket. Accuracy alone would
hide that; per-bucket precision/recall exposes it.

Definitions:

- **Precision:** of the items filed into a bucket, how many truly belong there?
- **Recall:** of the items that truly belong in a bucket, how many were caught?
- **Calibration:** when the model says confidence near 0.8, is it right about
  80% of the time?
- **Regression:** a change makes a measured result worse than the prior
  accepted run on the same dataset version.
- **Golden case:** a fixed input with an expected output or checkable rule,
  reviewed by a human and reused after changes.

## 2. Dataset rules: dummy, public, labeled, local

Use the least sensitive dataset that can answer the question.

| Dataset kind | Examples | May be committed? | Use |
| --- | --- | --- | --- |
| Synthetic dummy | Fictional ACME/DEMO companies, invented filing passages, round portfolio weights | Yes | CI contract tests, prompt examples, guardrail tests, demo data. |
| Public | Public filing passages, public company facts with source/date, public index membership snapshots | Yes, if license/terms allow and provenance is recorded | Retrieval, extraction, scorecard, and screen tests. Record source URL/accession, as-of date, and retrieval date. |
| Human-labeled public/dummy | Paul labels fictional/public cases with bucket, claim support, or shock expectations | Yes, if the underlying cases are dummy/public | Classification agreement, citation support, shock sanity. |
| Real-derived local | Labels or cases derived from Paul’s actual holdings, overrides, journal, or snapshots | **No. Local/gitignored only.** | Personal calibration and final acceptance on the real portfolio shape, without publishing it. |
| Provider-cached | Price/fundamental caches from free-tier APIs | Only if provider terms allow; default no | Local runtime cache. Do not commit or redistribute unless terms clearly permit it. |

Rules:

- Every eval dataset has a version, creation date, source description, labeling
  instructions, and a changelog. Changing labels creates a new dataset version.
- Split cases into development and held-out sets when the set is large enough.
  Tune prompts on development cases; report held-out results for model choice.
- Include edge cases on purpose: foreign ADRs with partial Form 20-F data, ETFs,
  money-market funds, unprofitable growth, profitable cyclicals, missing cost
  basis, stale prices, ambiguous themes, and prompt-injection text inside
  filing passages.
- Form 20-F is the annual report foreign companies listed in the United States
  file with the SEC. It is roughly the foreign equivalent of a U.S. 10-K and is
  often less detailed, so ADR cases must test explicit data-gap behavior.
- Point-in-time rule for screens/backtests: use only data that existed on the
  evaluation date. No peeking at later restatements, later index membership, or
  future prices. “Lookahead” means accidentally using future information; it
  makes results look better than reality.
- Eval inputs must not contain secrets, brokerage credentials, local file paths,
  or real account labels. Real-derived local sets still minimize fields: ticker
  and label may be enough; balances and weights usually are not.

## 3. Evaluation suites by AI point

Thresholds below are **proposals requiring Paul’s approval** unless they restate
a safety invariant. They are starting bars for discussion, not advice and not
silent defaults. Once Paul approves a bar, record the decision and date here and
in the decision log.

| Suite | AI point / feature | Dataset | Metrics | Proposed bar / gate |
| --- | --- | --- | --- | --- |
| `ai1_classification` | AI-1 bucket classification | Labeled dummy/public holdings plus local real-derived labels for personal runs | Agreement, per-bucket precision/recall, confusion matrix, review-queue rate, schema-valid rate, calibration | **Proposal:** agreement ≥ 90% on held-out labeled set; every disagreement inspected; schema-valid rate 100% after gateway rejection rules; no speculative→quality errors without review flag. |
| `ai2_numeric_fidelity` | AI-2 explanation | Computed dummy snapshots with known facts | Number-check pass rate, unsupported-number count, violation-mention completeness, template-fallback correctness | **Invariant:** 100% of displayed AI numbers verified; any unverified draft is rejected/regenerated/template-replaced. |
| `ai3_citation_support` | AI-3 filing extraction | Public filing questions with known passages; synthetic injection passages | Claim support rate, dropped-claim rate, citation-ID validity, data-gap correctness | **Proposal:** ≥ 95% of retained claims supported; unsupported claims dropped 100%; invented citation IDs 0. |
| `ai4_shock_mapping` | AI-4 scenario translation | Hand-written scenarios, including second-order exposure cases | Expected theme/sector/name coverage, shock range validity, editability, missing-exposure rate | **Proposal:** all seeded second-order exposures caught or explicitly warned; out-of-range shocks rejected 100%. |
| `ai5_assumption_challenger` | AI-5 warnings | Seeded double-count, contradictory-shock, and clean-control cases | Warning precision/recall, false-warning rate | **Proposal:** seeded double-counts warned; clean controls mostly silent. Exact percentages need Paul approval after first dataset exists. |
| `ai6_card_stability` | AI-6 action cards | Same dummy inputs repeated; week-over-week dummy snapshots | Flip-flop rate without new evidence, evidence completeness, counterargument presence, stale-data blocking | **Proposal:** no flip-flops without new evidence; stale-data block 100%; counterargument present when required by config. |
| `ai7_preference_flags` | AI-7 inconsistency flags | Synthetic journals with known stated-vs-revealed policy gaps | Flag precision by manual review, false-flag examples | **Proposal:** manual review of every flag in early phases; no automatic policy edit ever. |
| `ai8_watchlist_brief` | AI-8 briefs/bear cases | Point-in-time dummy/public screen snapshots | Per-lane gate reproducibility, lane assignment/deduplication, brief faithfulness, bear-case presence, trigger validity | **Proposal:** gates reproduce exactly from stored inputs; brief numbers verified 100%; no lookahead in audit. |
| `ai9_retrieval` | AI-9 embeddings/RAG | Labeled filing queries with known relevant passages | Recall@5, Recall@10, mean reciprocal rank, filter correctness | **Proposal:** report Recall@5 for every chunking/embedding change; regression blocks change unless Paul accepts tradeoff. |
| `ai10_scorecard_explanation_contract` | AI-10 on-demand scorecard explanation | Synthetic scorecard facts and mocked model outputs | Schema validity, supplied fact IDs, numeric fidelity, recommendation-language rejection, retry and template fallback | **Invariant:** invalid or unsupported output is never displayed; every number shown by AI must match supplied computed facts. |
| `guardrails` | Deployment/privacy | Synthetic canaries and misconfiguration cases | CI gate, artifact scan, runtime assertion, demo banner, local real run unaffected | **Invariant:** all guardrail tests pass before first real import and before demo publication. |
| `config_registry` | Configuration layer | Registry definitions and dummy profiles | Parameter consumer audit, preview/apply/rollback, invalid-combination rejection | **Invariant:** no dead knobs; invalid config applies nothing. |

### 3.1 Calibration measurement

For AI-1, AI-3, AI-6, and any output with confidence:

- Bucket predictions by confidence range, for example 0.50–0.59, 0.60–0.69,
  0.70–0.79, 0.80–0.89, 0.90–1.00.
- In each bucket, compare average confidence with observed correctness.
- Report sample count beside every calibration number. Ten cases cannot prove
  calibration; they can only smoke-test the plumbing.
- If confidence is badly calibrated, options are: raise review thresholds,
  adjust prompts, choose another model, or stop displaying raw confidence as if
  it were a probability. Threshold changes are configuration changes with
  preview and audit.

Example: 20 classifications have confidence near 0.8 and 12 are correct. The
model sounds 80% sure but is right 60% of the time. Keel should send more of
those cases to review until evidence improves.

### 3.2 Human review

Metrics do not replace reading outputs. For each model/prompt change, Paul or a
reviewer spot-checks:

- Every AI-1 disagreement in small sets; a sample in large sets.
- Explanations for clarity, correct percentage-point language, and no trade
  recommendation in Phase 1.
- Counterarguments/bear cases for honesty: the strongest case against, not a
  straw man.
- Data-gap behavior: “we cannot score this honestly” is a correct answer for
  some ADRs, ETFs, and cash.

Record reviewer, date, dataset version, model, prompt version, and decision.

## 4. Model selection criteria

Specific models are settled by evals on Paul’s M1 Max. A model class is a size
and capability tier, for example a 27B–31B primary class or a 9B–12B fast
class. “B” means billions of parameters, the learned numbers inside the model.
The class is planned; the exact model inside the class must earn its place.

Selection criteria, in order:

1. **Safety and contract behavior:** structured-output validity, evidence use,
   refusal to invent citations/numbers, prompt-injection resistance.
2. **Task quality:** classification agreement, extraction support, explanation
   faithfulness, shock coverage, retrieval quality for embedding models.
3. **Calibration:** confidence means something measurable.
4. **Latency and memory:** response time on the M1 Max, resident memory with the
   configured context, load time, behavior when memory is tight.
5. **Disk cost:** download size and whether losers can be deleted cleanly.
6. **Operational fit:** available through Ollama, stable model identifier,
   license suitable for local personal use, no hosted dependency for real data.
7. **Human judgment:** clarity and honesty of sample explanations and
   counterarguments.

Sequential bake-off process:

1. Shortlist candidates per role. Check disk/memory before downloading.
2. Freeze dataset version, prompts, temperature, context budget, and scoring
   rubric.
3. Download one candidate into Ollama; run the suites; store the eval run.
4. Repeat sequentially for the next candidate. Large models run one at a time.
5. Compare metrics, latency, memory, failures, and human spot-check notes.
6. Paul chooses. Record the decision, set `ai.model.*` in configuration, and
   delete or retain losing downloads deliberately.
7. Before any later swap, rerun the same suites. A newer model must beat the
   incumbent on Keel’s cases, not merely have a better public benchmark.

LM Studio may help Paul audition models interactively for learning. Keel’s eval
scripts call Ollama’s programmatic local API so app behavior, eval behavior,
and CI contract tests use the same path.

## 5. CI evals vs local evals

CI means continuous integration: automated checks on every commit or pull
request. CI must be fast, deterministic, and free of real data and live model
downloads.

| Check | CI | Local | Reason |
| --- | --- | --- | --- |
| Unit tests for conformity/stress/ratio math | Yes | Yes | Deterministic; fixture portfolios only. |
| API/AI schema contract tests | Yes | Yes | Validates shapes without a live model. |
| Guardrail gate + artifact/secret scan | Yes | Yes | Privacy invariant; synthetic canaries only. |
| Config registry audit, preview/apply/rollback tests | Yes | Yes | No dead knobs; invalid config rejected. |
| Prompt file lint/version presence | Yes | Yes | Prompts are versioned files, not scattered strings. |
| Recorded-fixture evals with fake/stub model outputs | Yes | Yes | Tests scoring code and rejection paths deterministically. |
| Live Ollama model evals | No, unless a self-hosted runner is explicitly approved | Yes | Models are large, hardware-specific, and results belong to Paul’s M1 Max. |
| Real-derived labeled evals | **Never** | Yes, local/gitignored | Real labels must not enter CI artifacts or the repo. |
| Public filing retrieval/extraction evals | Recorded fixtures only | Live fetch optional | Avoid flaky network and provider-limit failures in CI. |
| Backup/restore drill | Synthetic DB in CI | Real backup drill locally | Proves restore without exposing real data. |

CI failures block merge for invariants and deterministic contracts. Local live
eval regressions block prompt/model changes until Paul reviews them.

## 6. Regression gates and change rules

A prompt, model, embedding, chunking, schema, or threshold change requires:

1. Before/after eval runs on the same dataset version, or a documented reason
   the dataset version changed.
2. Metrics table with sample counts, not percentages alone.
3. List of new failures and fixed failures.
4. Latency/memory notes for model changes.
5. Human spot-check note for narrative changes.
6. Decision record: accept, reject, or accept with known tradeoff.

Regression gate proposals, requiring Paul’s approval before enforcement:

- **Proposal:** AI-1 agreement may not drop by more than 2 percentage points on
  the held-out set without explicit acceptance.
- **Proposal:** AI-3 retained-claim support may not drop below the approved bar;
  unsupported retained claims are always a failure.
- **Proposal:** AI-9 Recall@5 may not drop on the labeled query set when
  chunking or embedding model changes, unless latency/memory gains justify it
  and Paul accepts.
- **Invariant:** numeric fidelity for displayed text remains 100% verified.
- **Invariant:** schema-invalid output is rejected; a rise in invalid-output
  rate is a quality regression even if final displayed output stays safe.
- **Invariant:** guardrail, stale-data block, and hosted-provider refusal tests
  must pass.

Do not weaken a test, dataset label, or threshold merely to make a change pass.
If the bar itself is wrong, change it explicitly with Paul’s approval and record
why.

## 7. Eval run records and observability

Store each run with:

- `run_id`, suite, dataset version, split (`dev`, `held_out`, `local_real`),
  model, provider/runtime, prompt version, schema version, temperature, context
  tokens, started/finished timestamps.
- Case count, pass/fail counts, metrics, calibration buckets, latency summary,
  memory notes, and regression comparison to the prior accepted run.
- Failure examples. Dummy/public failures may be committed in reports;
  real-derived failures stay local.
- Reviewer decision and date.

Every production AI call also logs to `ai_calls` as defined in the data
dictionary. Eval runs and production calls share model/prompt/schema vocabulary
so “the model that passed evals” is the same identifier the app runs.

No telemetry leaves the laptop. Eval reports shared outside the machine must use
dummy/public examples only.

## 8. Phase-by-phase minimums

- **Phase 1:** AI-1 classification eval, AI-2 numeric fidelity, schema rejection,
  AI-unavailable fallback, config registry audit, deployment guardrails.
- **Phase 2:** AI-3 citation support, AI-9 retrieval recall, scorecard ratio
  fixtures, ADR/ETF/cash data-gap cases, and AI-10 explanation contract tests.
- **Phase 3:** AI-4 shock mapping, AI-5 seeded double-counts, stress-engine
  arithmetic fixtures.
- **Phase 4:** AI-6 stability/stale-data/evidence gates, AI-7 manual flag review,
  journal outcome tracking without pretending outcomes prove advice quality.
- **Phase 5:** watchlist point-in-time audit, AI-8 brief faithfulness, expiry and
  removal-trigger tests.

## 9. Open decisions for Paul

These are intentionally not settled by this document:

1. Approve or adjust each proposed threshold after first model results exist.
2. Decide minimum held-out set sizes before model choice is treated as settled.
3. Decide whether any live-model eval should ever run on a self-hosted CI
   runner; default is local only.
4. Decide how long eval reports and local real-derived labels are retained.
5. Choose final primary/fast/embedding models after the sequential bake-off.

## 10. Model choice record, December 30, 2026

Sequential bake-off on Paul's M1 Max under prompt v2, AI-1 labels v1,
AI-2 labels v2, structured outputs, thinking disabled, seed 42.
Held-out results (10 AI-1 + 6 AI-2 cases each):

| Model | AI-1 exact | AI-1 acceptable | Review flags | AI-2 number fidelity | Median latency |
| --- | ---: | ---: | ---: | ---: | ---: |
| qwen3.5:9b | 90% | 100% | 50% | 5/6 | 8-10s |
| gemma4:12b | 80% | 100% | 70% | 5/6 | 9-12s |
| qwen3.8:27b | 80% | 100% | 70% | 4/6 | 22-23s |
| gemma4:31b | 90% | 100% | 80% | 5/6 | 24-26s |

Paul chose **fast `qwen3.5:9b`** (best fast classification on dev and
held-out; weak review flagging is covered by deterministic review forcing)
and **primary `gemma4:31b`** (best overall held-out profile; Gemma's
explanation-fidelity edge held at both sizes on dev). Primary choice is
provisional for Phase 2: scorecard extraction is not covered by AI-1/AI-2
suites, so re-run a bake-off with extraction cases before Phase 2 relies
on it. Embedding model deferred to Phase 2 retrieval evaluation.

## 11. Model choice revision, January 1, 2027

A second local AI-1 eval ran on January 1, 2027, against Paul's own labels
with sector evidence populated and prompt v3. Aggregate results only; no
per-holding results are recorded here.

| Model | Agreed | Rejected | Agreement |
| --- | ---: | ---: | ---: |
| gemma4:12b | 34/47 | 0 | 72.3% |
| qwen3.5:9b | 28/47 | 2 | 59.6% |

Per-bucket agreement was healthy for quality-expensive and speculative tail
under both models. The two weak buckets were fits-preference, where the
supplied trailing P/E facts were wrong before the TTM fix, and diversifiers,
where the model had no sector evidence and a one-line definition. Both
causes were addressed in the same step: true trailing-twelve-month fact
computation, SIC sector evidence, and prompt v3's role-versus-sector
guidance.

**Decision (January 1, 2027): `gemma4:12b` is the permanent fast model.**
It agreed on more holdings and rejected none, and the earlier preference for
`qwen3.5:9b` rested on a smaller held-out suite that did not include sector
evidence. Primary stays `gemma4:31b`. The embedder remains deferred to Phase
2 retrieval evaluation.

## 12. AI-10 scorecard explanation contract, January 2, 2027

The new `ai10/v1` prompt is covered by deterministic mocked-output tests using
synthetic scorecard facts. The contract suite passed 5/5 cases with:

```sh
npm test -- tests/scorecard-explanation.test.ts
```

The cases cover summary selection, valid cited output, invented-number
rejection with one retry, schema and unknown-citation rejection followed by
template fallback, recommendation-language rejection, and Ollama-unavailable
fallback. No live model was called; this result verifies the contract and
failure paths, not explanation quality or model selection.
