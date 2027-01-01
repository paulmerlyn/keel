# ADR 0013: Fundamentals refresh endpoint

Date: 2026-12-31
Status: accepted

## Context

Step 7 implemented SEC fundamentals fetching but exposed no route or
button, so refreshing required a manual call. Ordinary actions must
not need a terminal. The follow-up added POST
/api/v1/fundamentals/refresh and a dashboard button.

## Decision

Revise the contract to 1.3.4, declaring the refresh endpoint and its
FundamentalsRefreshResult shape as implemented: provenance, skipped,
reason, fetched/cached/failed/dataGaps counts, and per-ticker
outcomes. The endpoint is local-only (FUNDAMENTALS_REFUSED
otherwise); demo mode returns skipped and never calls SEC.

## Consequences

Fundamentals refresh is a product action with a declared contract.
Sequential fetching at the configured rate limit is accepted for
Phase 1; progress streaming is deferred until portfolio size makes
the wait a problem.
