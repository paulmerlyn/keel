# ADR 0014: Deterministic earnings-durability scorecards

- Status: Accepted
- Date: 2027-01-02
- Deciders: Paul

## Context

Step 8 adds a company-level earnings-durability scorecard based on cached
fundamentals and imported prices. Results need to be reproducible, explainable,
and safe when filings omit data. The existing Phase 2 API stubs also need a
stable response contract.

## Decision

Compute debt, cash generation, return on capital, earnings stability, and
valuation tests with deterministic TypeScript. Combine only scored tests using
their configured weights; require the configured minimum before returning an
overall score. Missing concepts and inapplicable tests remain explicit rather
than being filled with guesses. ROIC is not applicable when invested capital
is at or below the configured percentage of total assets, falling back to
zero when assets are unavailable.

Persist each result as an append-only SQLite row and expose it through
`POST /api/v1/scorecards` and `GET /api/v1/scorecards/{ticker}`. Revise the
OpenAPI contract to 1.4.0. Computation uses cached data only; demo mode uses
synthetic fundamentals and makes no SEC request. Non-local deployments refuse
real data.

## Consequences

Scorecards retain per-test inputs, periods, thresholds, confidence inputs,
provenance, and data gaps. The scorecard defaults marked as proposals remain
tunable through the parameter registry. Historical P/E remains an explicit
`price_history_unavailable` gap until Paul approves a price-history source.

## Alternatives considered

- Asking an AI model to grade fundamentals was rejected because scorecard
  arithmetic and thresholds must remain deterministic.
- Updating a prior result in place was rejected because it would erase the
  history needed to reproduce and compare scorecards.
