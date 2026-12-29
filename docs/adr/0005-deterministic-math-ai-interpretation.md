# ADR 0005: Deterministic code owns numbers; AI owns interpretation

- Status: Accepted
- Date: 2026-12-26
- Deciders: Paul

## Context

A large language model (LLM) can classify borderline holdings, extract claims
from filings, translate a stress scenario into assumptions, write explanations,
and argue the countercase. It can also produce fluent text with wrong numbers,
unsupported claims, or invalid structure. Portfolio decisions need arithmetic
that can be reproduced, audited, and tested exactly.

Keel therefore needs a hard boundary between computation and interpretation.
"Deterministic" means the same inputs always produce the same outputs through
ordinary code and formulas.

## Decision

Deterministic code owns every number: portfolio weights, conformity scores,
drift, dollar distances, financial ratios, stress-test impacts, rankings that
depend on formulas, freshness checks, and configuration validation. Money is
stored as integer cents or decimal values; percentages are percentage points;
rounding happens only for display unless a specification says otherwise.

AI owns interpretation and language:

- classifying borderline holdings with evidence and confidence;
- explaining computed drift in plain English;
- extracting guidance, one-off items, legal exposure, and concentration claims
  from filings with citations;
- translating scenario descriptions into editable structured assumptions;
- drafting action cards and counterarguments from computed triggers; and
- explaining watchlist fit and bear cases.

Every AI output that Keel stores or shows must pass its contract:

- Structured output must match its schema exactly. Invalid output is rejected,
  not repaired by guessing missing fields.
- Extracted claims need citations that support them.
- Numbers in generated text are checked against computed source values. Text
  with an unverified number is rejected or withheld.
- Confidence and data gaps are explicit. "Insufficient filing data" is a valid
  result, not a failure to hide.
- Stale inputs block action cards instead of producing confident advice from
  old data.
- Low-confidence classifications go to a review queue. Paul's override wins and
  is remembered with its reason.

The model never executes trades, never changes configuration by itself, and
never receives real position-level data through a hosted provider. Real-data AI
work runs locally.

## Consequences

- The dashboard remains useful when AI is unavailable: scores, violations,
  drift, and flags still render from deterministic code.
- Prompts are versioned, model choice is configuration, and prompt or model
  changes require evaluation runs.
- AI features need validators, audit logs, review queues, and tests for bad
  output, not just happy-path demos.
- Explanations may be less free-form, but every number can be traced to stored
  inputs, policy version, and evidence.
- Some holdings will receive data-gap flags instead of scores. That honesty is
  required behavior.

## Alternatives considered

- **Let the LLM calculate and explain in one step.** Rejected. It makes errors
  fluent, hard to reproduce, and hard to test.
- **No AI; rules and spreadsheets only.** Rejected. It would miss the learning
  goal and the useful classification, extraction, scenario, and counterargument
  work.
- **Trust structured output because it usually parses.** Rejected. A missing
  confidence value or invented field must be rejected, not stored with a made-up
  default.
- **Show unsupported claims with a warning.** Rejected for stored analysis.
  Unsupported claims are dropped or sent for review; warnings do not turn them
  into evidence.
