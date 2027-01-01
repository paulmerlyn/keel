# ADR 0011: Registry bucket hints and the registry_hint method

Date: 2026-12-31
Status: accepted

## Context

EWY and XAR are generic equity ETFs. Typing them in the instrument
registry did not keep them out of the review queue, because no
deterministic bucket rule exists for generic ETFs, and Paul decided
against adding one: not every ETF is ballast. Paul instead chose a
per-symbol registry bucket hint for EWY and XAR only, filing both
into diversifiers, matching how he labeled them himself.

A hint is neither a deterministic rule nor a user override, and the
stored classification method must say what actually happened.

## Decision

Registry entries may carry an optional bucket hint. Classification
order is: user override, deterministic instrument rule, registry
bucket hint, review queue. Hints are per-symbol policy decisions;
adding one is a policy choice, recorded in the runbook.

The classification method enum gains registry_hint, in the database
CHECK constraint (migration 003) and in the API contract (1.3.2),
including the Phase 2 positions response, so the contract never lags
the stored values.

## Consequences

A fresh import files EWY and XAR into diversifiers with method
registry_hint and evidence naming the registry entry. Generic ETFs
without a hint still queue for Paul's decision. If hints ever grow
beyond a handful, they should move into configuration where Paul can
see and edit them.
