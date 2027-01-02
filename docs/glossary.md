# Glossary

Plain-English definitions for finance, AI, and Keel terms. When a document uses
one of these terms, it means what this page says. Examples use dummy data only.
Short explanations shown by page help buttons are centralized in the
[UI glossary module](../src/app/glossary.ts); keep those strings consistent
with the definitions here.

## Finance terms

**Action card** — One suggestion in the action queue, with its trigger,
evidence, strongest counterargument, confidence, and what would change the
conclusion. Approving a card records intent; Keel never trades.

**ADR (American depositary receipt)** — A U.S.-traded certificate representing
shares of a foreign company. It gives dollar pricing and U.S. brokerage
convenience, while the company's main filings may be in its home country.

**Basis point (bp)** — One hundredth of a percentage point. 100 bp equals
1 percentage point, so "rates +100 bp" means rates up by 1 percentage point.

**Beta** — A rough measure of how much a stock moves when the market moves.
Beta 1.5 suggests about a 1.5 percent move for a 1 percent market move. Keel
shrinks noisy beta estimates toward 1.0.

**Bucket** — A labeled group of holdings by role in the portfolio, such as
quality value, AI/data-center exposure, diversifiers, speculative tail, or
cash. A bucket has policy targets or limits chosen by Paul.

**Capex (capital expenditure)** — Spending on long-lived assets such as
servers, equipment, and facilities. Free cash flow subtracts capex from
operating cash flow.

**Cash band / cushion** — The target range for cash-like holdings. Below the
band is a thin cushion; above it, idle cash may drag on returns.

**Conformity** — How well the actual portfolio matches Paul's chosen bucket
bands, caps, and other policy rules. Conformity is explainable: Keel shows the
score, the violations, and the distance to each band.

**Conformity snapshot** — A saved, dated record of one conformity calculation:
score, violations, drift, and the exact inputs and policy version used. A past
snapshot can be reproduced and compared with later ones.

**Cost of capital** — The return investors require for bearing a company's
risk. Return on invested capital above cost of capital creates value.

**DCF (discounted cash flow)** — A valuation method based on forecast future
cash flows. Keel avoids presenting DCF as precise truth because small forecast
changes can move the answer a lot.

**Drawdown** — A fall from a peak value. Example: earnings down 40 percent from
their high is a 40 percent drawdown.

**Drift** — Movement away from policy bands over time, and the reasons for it.
Keel attributes drift to price moves, trades, dividends, or other named causes
where the data supports it.

**EBITDA** — Earnings before interest, tax, depreciation, and amortization. It
is a rough operating-earnings measure, not cash flow.

**EPS (earnings per share)** — Net income divided by share count. It is the
denominator of the P/E ratio.

**ETF (exchange-traded fund)** — A traded basket of assets. An ETF has no
earnings of its own, so Keel does not give it an earnings scorecard; it uses
theme tags and look-through where data allows.

**FCF (free cash flow) / FCF yield** — Operating cash flow minus capex. FCF
yield is free cash flow divided by market value.

**Flags-only mode** — A lower-assertiveness action-queue mode, `flags_only`.
Cards flag an issue and show evidence, but name no buy, trim, or sell amount.
It is not the starting mode; see sized card.

**Form 20-F** — The annual report foreign companies listed in the United States,
including ADR issuers, file with the SEC. It is roughly the foreign equivalent
of a U.S. company's 10-K annual report and is often less detailed.

**GAAP** — Generally accepted accounting principles. "GAAP-profitable" means
profitable under standard accounting rules, not only under adjusted figures.

**Guidance** — Management's own forecast for coming quarters. Keel can check
later whether the company delivered against it.

**IRA (individual retirement account)** — A tax-advantaged retirement account.
Keel treats account location as context for decision cards, not as a trading
instruction.

**Leverage / interest coverage** — Leverage here means net debt divided by
EBITDA. Interest coverage is EBITDA divided by interest expense. Together they
help test whether debt is manageable.

**Look-through** — Looking inside a fund or ETF at its underlying holdings to
measure overlap and theme exposure.

**Market cap** — Share price times shares outstanding: the market's total price
for the company.

**Money-market fund** — A cash-like fund holding very short-term, high-quality
debt. It aims for a stable share price plus yield and counts toward the cash
band.

**Multiple compression** — Investors paying fewer dollars per dollar of
earnings, so the P/E ratio falls even if earnings hold up.

**Net debt** — Total debt minus cash: what would remain owed after spending the
cash pile.

**One-off item** — A non-recurring gain or charge that distorts a period's
earnings. Keel flags these instead of treating them as durable profit.

**Optionality** — Speculative positions held not for current earnings but for
the chance of a large future payoff if things go right. Most such tickets expire
worthless; a few pay many times over.

**P/E (price-to-earnings) ratio** — Price divided by earnings per share: dollars
paid per $1 of annual earnings. A low P/E is helpful only if the earnings are
durable.

**Percentage point (pp)** — The arithmetic difference between percentages. A
move from 7 percent to 9.4 percent is +2.4 percentage points. Keel reports drift
in pp and dollars.

**ROIC (return on invested capital)** — After-tax operating profit divided by
capital invested in the business. It tests whether growth earns its keep.

**Single-name cap** — The maximum portfolio share allowed for one company
position, currently 5%, aggregated across accounts. Cash, gold, ETFs, and
mutual funds are exempt. It is a concentration limit.

**Sized card** — An action card that includes a suggested dollar amount
computed by deterministic code. Keel’s starting mode is
`sized_with_funding`, which also names the funding source (decision A2,
revised December 29, 2026).

**Stock-based compensation** — Paying employees in shares. It is a real cost
that adjusted earnings often exclude.

**Stress test / reverse stress test** — A stress test applies assumed shocks,
such as a sector falling by a stated percent, and computes the impact. A
reverse stress test solves for the shock that would cause a chosen loss.

**Thesis / kill criteria** — The recorded reason for holding a position. Kill
criteria are the evidence that would end that thesis.

**Trim card** — An action card suggesting reducing a position — selling part,
not all — for example to bring a bucket back under its cap.

**Turnover budget** — A cap on total trading over a period, used to prevent
churn from small or unstable suggestions.

**XBRL** — Machine-readable tagging of financial statements in SEC filings. It
lets Keel read reported numbers reliably instead of scraping formatted text.

## AI and system terms

**AI-1 through AI-9** — Keel's nine numbered model touchpoints, such as
classification, drift explanation, filing extraction, scenario translation,
action-card drafting, and filing retrieval. Each has its own contract,
guardrail, and evaluation.

**AI unavailable** — The local model cannot answer right now: Ollama stopped or
crashed, model not downloaded or still loading, out of memory, wrong configured
model name, or computer asleep. Keel shows deterministic content, the reason,
and a fix hint. It never invents replacement text.

**BM25** — A classic keyword-search ranking method. Keel can combine it with
vector search so exact terms and similar meanings both count.

**Cache / TTL** — A cache is a stored copy kept to avoid fetching or computing
again. TTL, or time to live, is how long the copy may be reused before refresh.
Keel caches in SQLite tables.

**Calibration** — Confidence scores matching reality. Items scored 0.8 should be
right about 80 percent of the time.

**CI/CD** — Continuous integration and continuous deployment: automated checks
that run on code changes and before deployment, including Keel's dummy-data
guardrail.

**Citation support rate** — The share of extracted claims whose cited passage
genuinely supports them. Unsupported claims are dropped or sent for review.

**Confidence** — Strength of evidence for an analysis. It is never a probability
that a stock will rise.

**Context window / token** — The context window is how much text the model can
consider at once. A token is a chunk of text, roughly three quarters of a word
in English.

**Deterministic** — Same inputs, same outputs, through ordinary code and
formulas. Keel's arithmetic is deterministic; model prose is not.

**Dummy (demo) portfolio** — The invented synthetic fixture with round numbers,
labeled "Demo data." It is the only dataset a public demo may serve.

**Embedding / vector** — A list of numbers that positions text by meaning, so
passages about similar things sit near each other. Embeddings find related
passages; they do not prove a passage is true or current.

**Evaluation (eval)** — Measured tests of model behavior, such as classification
agreement, citation support, numeric fidelity, and suggestion stability. Prompt
or model changes require an eval run.

**Fail closed** — If safety cannot be confirmed, stop with an error instead of
proceeding. Missing deployment information is treated as unsafe.

**Few-shot context** — A few labeled examples included in a prompt to steer the
model's answer format or classification.

**Fixture** — A committed sample dataset used for tests and the demo. Keel's
demo fixture is invented dummy data.

**Freshness budget** — The maximum allowed age of a dataset. Older than that,
Keel refuses action cards and names the stale input.

**GGUF** — A common file format for local model weights.

**Guardrail** — A hard check that refuses an unsafe action, such as invalid
model output, an unsupported claim, stale data for action cards, or real data in
a non-local deployment.

**Hallucination** — Fluent model output that is false. Keel's defenses are
retrieval, citations, schema validation, number checking, and review queues.

**KV cache** — The model's attention scratchpad for the current context. It
grows as context grows and uses memory.

**LLM (large language model)** — The AI text model. For real data in Keel, it is
always open-weights and local.

**LM Studio** — A graphical local-model app. It is an optional learning sandbox
for Paul, not part of Keel's runtime.

**Model class** — A size and capability tier, not a specific model. "27B-31B
class" means any model in that range; evaluations choose the specific model and
configuration records it.

**Ollama** — The local model runner Keel calls through an API. It loads models,
serves requests from Keel and eval scripts, and keeps model choice in
configuration.

**Open-weights** — Model weights that can be downloaded and run locally, as
opposed to a cloud-only model.

**Parameters / weights / "B"** — A model's learned numbers. "B" means billions:
27B is 27 billion parameters. Bigger is generally more capable and heavier.

**Precision / recall** — Precision: of items labeled X, how many truly are X.
Recall: of the true X items, how many were caught.

**Prompt versioning** — Prompts stored as versioned files. A prompt change is a
behavior change and needs evaluation evidence.

**Provenance** — Dataset origin recorded with the data: `source: "real"` or
`source: "demo"`, plus dataset identifier and version.

**Provider abstraction** — One interface over local or hosted models, so swapping
providers is configuration plus evaluation, not a refactor. Hosted providers are
dummy-data only.

**Q4 quantization** — Storing model weights in about 4 bits each so the model
fits local memory and disk, at a small quality cost.

**RAG (retrieval-augmented generation)** — Retrieving source passages first, then
generating an answer from those passages with citations. It is an open-book exam
instead of answering from model memory.

**Schema / structured output** — The exact agreed format a model reply must
match: field names, types, and allowed values. A reply that does not match is
rejected, never fixed up by guessing.

**Temperature** — A sampling-randomness setting. Low temperature suits extraction
and classification; higher temperature can help counterarguments.

**Tool allowlist** — The fixed set of functions a model may request. Everything
else is refused.

## Keel-specific terms

**Ballast** — The steadier part of the portfolio, such as diversifiers and cash,
that is meant to reduce dependence on one theme.

**Diversifier** — A holding whose primary role is exposure to economic drivers
materially different from the tech, IT, and AI core. That includes individual
stocks in defense, shipping, energy, consumer, and financials held for ballast,
plus country, gold, and bond funds. Sector is evidence for the role, not a rule:
a durable non-tech compounder held for earnings quality can still be
`fits_preference` or `quality_expensive`, and a speculative holding stays
`speculative_tail` whatever its sector.

**SIC code** — The Standard Industrial Classification code the SEC assigns to
each filer, with a plain-English description. Keel maps the code to a broad
sector label deterministically and supplies both to AI-1 as evidence. A missing
SIC is an explicit data gap, never a guessed sector.

**Conformity engine** — The deterministic TypeScript module that computes score,
violations, and drift from positions plus policy.

**Decision journal** — The record of action cards Paul approved, rejected, or
deferred, with reasons. It helps Keel surface inconsistency with stated policy.

**Definition of Ready** — The Phase 0 checklist that must pass before Phase 1
coding begins.

**Invariant** — A safety rule configuration cannot turn off. Examples: no trade
execution, no real data in non-local deployments, no hosted-model access to real
positions, and no evidence-free AI claims.

**Number checker** — The deterministic validator that verifies every number in
model-written text against computed source values.

**Parameter registry** — The single list of tunable settings: name, group, type,
default, allowed range, unit, effect, and consuming features. Settings UI,
validation, and documentation are generated or checked from the same definitions
so they cannot drift apart.

**Policy profile** — A versioned set of portfolio policy and tuning parameters.
Preview shows the effect before apply; rollback reactivates a prior version
without rewriting history.

**Review queue** — The place low-confidence classifications, unsupported claims,
and ambiguous cases wait for Paul's judgment instead of being silently filed.

**Watchlist** — Candidates Keel screens in bucket-specific lanes, each with
its own gates and quota. A candidate brief must name its intended bucket
and say what holding it would compete with or replace.
