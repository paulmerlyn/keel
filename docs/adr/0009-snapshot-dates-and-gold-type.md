# ADR 0009: Snapshot as-of date, computedAt, and etf_gold instrument type

Date: 2026-12-31
Status: accepted
Contract: OpenAPI 1.3.0 (from 1.2.0)

## Context

First real-data use surfaced two contract mismatches. A conformity snapshot
stamped its run timestamp as `asOf`, so an evening run in California showed
the next UTC date even though the positions were as of the import date. The
dashboard now shows the positions as-of date, but `ConformitySnapshot.asOf`
was typed `date-time` while the value is a date. Separately, gold ETFs need
a distinct `etf_gold` instrument type so deterministic rules can file them
into diversifiers and exempt them from the single-name cap; the 1.2.0
InstrumentType enum had no such value.

## Decision

- `ConformitySnapshot.asOf` is `format: date`: the positions as-of date
  from the import. It never rolls forward because conformity ran in the
  evening.
- `ConformitySnapshot.computedAt` is required, `format: date-time` (ISO
  8601 UTC): when the snapshot was computed. Display layers render it in
  local time.
- `InstrumentType` gains `etf_gold`. Generic stored types (`etf`, `other`,
  empty) may be refined to it by the instrument registry; specific stored
  types are never overwritten.

## Consequences

Additive except for the `asOf` format narrowing from date-time to date,
which matches every other as-of field in the contract (import preview,
import commit, positions). Clients must not parse snapshot `asOf` as a
timestamp. `GET /positions` may now expose `etf_gold` validly.
