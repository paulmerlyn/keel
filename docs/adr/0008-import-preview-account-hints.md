# ADR 0008: Import preview account-recognition hints

Date: December 31, 2026
Status: Accepted by Paul

## Context

The first real import preview (contract 1.1.0) listed accounts only as opaque
`acctref_…` hashes and asked the user to label each one. A user cannot tell
which hash is their Rollover, SEP, or Roth IRA from the page, and a wrong
label persists. Identifying accounts required a terminal script, which is
unrealistic for less technical users.

## Decision

Revise the contract to 1.2.0, additively. Each `ImportPreviewAccount` gains:

- `maskedAccountNumber`: last four characters only (for example `••••1234`),
  computed in the parser and returned only in the local preview response.
  It is never stored in the database and never logged. The salted hash
  remains the only persisted account identifier.
- `positionCount` and `totalValueUsdCents` for the account.
- `topSymbols`: up to five largest holdings by value, as a cross-check.

`ImportPreview` gains overall `positionCount` and `totalValueUsdCents`, and
the import page must show warnings. Account type is chosen from a dropdown
(rollover_ira, sep_ira, roth_ira, traditional_ira, taxable, other) rather
than free text.

Demo mode masks its synthetic account numbers the same way, so the public
demo shows identical UX with invented digits.

## Consequences

- Step 5's preview is re-implemented against 1.2.0 before Paul's first real
  import is committed, so the fixed UX is what gets validated.
- The freeze discipline stands: this is a deliberate, recorded revision.
