# ADR 0004: Manual CSV import; no brokerage credentials or trade path

- Status: Accepted
- Date: 2026-12-26
- Deciders: Paul

## Context

Keel needs current positions. The convenient options are brokerage login,
account-aggregation services, or application programming interfaces (APIs)
that can read accounts automatically. Those options create credential storage,
third-party access, account-security, and scope-creep risks. They can also blur
the line between decision support and trading.

Keel's job is to check the portfolio against Paul's policy, test earnings
quality, run stress tests, and prepare decision cards. Paul remains the person
who decides and, if he chooses, trades at the brokerage outside Keel.

## Decision

Keel imports positions from a manually exported comma-separated values (CSV)
file. Paul exports the file from the brokerage, Keel parses it defensively,
shows a diff preview, and only then commits the import. The raw file and its
hash are kept locally for audit, outside the repository.

Keel stores no brokerage password, no brokerage session, and no account
aggregator connection for portfolio import. In particular, Keel does not use
Plaid or a similar aggregator to fetch holdings, and it has no trade-execution
path: no buy, sell, transfer, or order-placement code.

Approving an action card records Paul's intent and reasoning. It does not place
a trade. Any actual trade happens separately at the brokerage, and a later CSV
import reflects the result.

Read-only public or market-data sources may still be used for prices, filings,
and calendars, subject to their terms. Any required read-only API keys stay in
local environment files that are never committed. Those keys must not grant
access to Paul's brokerage account.

## Consequences

- Import is a deliberate manual step, with a preview that can catch wrong-file,
  duplicate, stale, or malformed-data mistakes.
- Re-importing the same file should be a no-op.
- Position freshness depends on export cadence, so Keel must show data age and
  block action cards when inputs are older than their freshness budget.
- There are no brokerage credentials to steal, rotate, or accidentally commit.
- Debugging uses dummy CSV fixtures, never a real export.
- If automatic import is ever reconsidered, it needs a new ADR, a threat model,
  and Paul's explicit approval. Convenience alone is not enough.

## Alternatives considered

- **Plaid or another account aggregator.** Rejected for Keel. It introduces a
  third party into exact holdings and a credential/connection lifecycle that
  CSV import avoids.
- **Direct brokerage API or login automation.** Rejected. It risks account
  security, may violate provider terms, and creates pressure toward trading
  features Keel must not have.
- **Manual typing of positions.** Rejected as the main path. It is error-prone
  and tedious; CSV import keeps the manual control without manual transcription.
- **Screen scraping.** Rejected. It is brittle, credential-adjacent, and hard
  to audit.
