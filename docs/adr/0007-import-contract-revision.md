# ADR 0007: Import contract revision (OpenAPI 1.1.0)

Date: December 31, 2026. Status: accepted by Paul.

## Context

The OpenAPI contract was frozen at 1.0.0 on December 29, 2026, before
the Vanguard CSV structure inspection later that day. The inspection
showed the positions table carries no as-of date and no account
label/type, so the importer must ask the user to confirm both. The
frozen import endpoints had no request fields for either, required a
non-null `asOf` in the preview, and required a conformity `snapshotId`
in the commit result — an output of the later conformity slice.
Particle-1 correctly stopped Step 5 implementation and reported the
gaps rather than changing the contract quietly.

## Decision

Revise the contract deliberately to 1.1.0:

- Preview request gains optional `asOf` and `accountMappings`.
- Preview response: `asOf` is nullable until confirmed, with a labeled
  `asOfGuess`; `accounts` are structured entries with an opaque
  `accountRef`, nullable label/type, and `needsMapping`. Raw account
  numbers never appear in the API.
- Commit request gains `asOf` and `accountMappings`, required when the
  preview left them unresolved; commit refuses rather than guessing.
- Commit response: `snapshotId` is nullable until the conformity slice
  creates snapshots; `classificationsQueued` may be empty and
  `aiStatus` may be `not_requested` before classification exists.

## Consequences

Step 5 implements against 1.1.0. Step 6 fills in snapshot and
classification outputs without another contract change. The freeze
discipline stands: future changes are dated revisions with a decision
record, never quiet implementation drift.
