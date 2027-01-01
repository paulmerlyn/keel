# ADR 0012: Deterministic review-forcing reasons in the contract

Date: 2026-12-31
Status: accepted

## Context

Step 7 added deterministic review forcing for AI-1: data gaps, stale
fundamentals or price, P/E near the fits-preference ceiling, negative
or distorted earnings, foreign filers, and model-requested review
queue a holding regardless of model confidence. The review-queue
reason enum in OpenAPI 1.3.2 predates these values.

## Decision

Revise the contract to 1.3.3. ClassificationReviewItem.reason gains
data_gap, stale_data, pe_near_ceiling, negative_earnings,
foreign_filer, and model_requested_review. Evidence items remain
{claim, source}, with source fact:<factId> for AI-1 evidence.

## Consequences

Clients can render why review was forced without guessing. New
forcing reasons require a contract revision, as with every enum.
