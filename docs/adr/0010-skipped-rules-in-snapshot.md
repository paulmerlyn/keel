# ADR 0010: Declare skippedRules in the conformity snapshot

Date: 2026-12-31
Status: accepted

## Context

POST /conformity/run and GET /conformity/latest have returned a
skippedRules array since Step 6, but OpenAPI 1.3.0 did not declare it.
Each item is an object with exactly two fields: rule (stable rule
identifier) and reason (plain-English explanation). The field carries
the explainability the score needs: a skipped rule, such as the theme
cap when no theme tags are stored, is excluded from the score
denominator, and the response says so.

## Decision

Revise the contract to 1.3.1. ConformitySnapshot gains a required
skippedRules array of {rule, reason} objects, matching the shape the
implementation already returns and pins with a test. No behavior
changes; the contract now describes the responses as they are.

## Consequences

Clients may rely on skippedRules being present on both conformity
endpoints. An empty array means every configured rule was evaluated.
