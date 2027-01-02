# Architecture Decision Records

An architecture decision record (ADR) is a short, dated note that records one
important design decision: the context, the decision, its consequences, and the
alternatives that were considered. ADRs explain *why* Keel is built the way it
is, so a future reader — human or AI coding assistant — does not have to guess
or silently reverse a settled question.

## Rules for this log

- ADRs are append-only. Do not rewrite history when a decision changes; add a
  new ADR that supersedes the old one and link the two.
- Every reversal of a recorded decision needs a new ADR with its date and
  reason, approved by Paul.
- Use plain English and U.S. spelling. Define jargon at first use.
- Examples use dummy data only. Never put real positions, balances, account
  details, exports, or screenshots in an ADR.
- Keep each ADR short enough to read in a few minutes. Link to the detailed
  specification instead of copying it.

## Index

| ADR | Decision | Status | Date |
| --- | --- | --- | --- |
| [0001](0001-local-first-never-publish-real-data.md) | Local-first; real portfolio data is never published | Accepted | 2026-12-26 |
| [0002](0002-file-based-sqlite.md) | Persistent file-based SQLite, not in-memory, Docker, Mongo, or cloud | Accepted | 2026-12-26 |
| [0003](0003-typescript-product-python-lab.md) | TypeScript for the product, Python for the AI/data lab, no third language | Accepted | 2026-12-26 |
| [0004](0004-csv-import-no-credentials.md) | Manual CSV import; no brokerage credentials, account aggregator, or trade path | Accepted | 2026-12-26 |
| [0005](0005-deterministic-math-ai-interpretation.md) | Deterministic code owns numbers; AI owns interpretation and explanation | Accepted | 2026-12-26 |
| [0006](0006-no-redis-ollama-runtime.md) | No Redis; Ollama is the model runtime and LM Studio is optional | Accepted | 2026-12-28 |
| [0007](0007-import-contract-revision.md) | Revise the import contract to collect missing dates and account mappings | Accepted | 2026-12-31 |
| [0008](0008-import-preview-account-hints.md) | Show safe account-recognition hints in import previews | Accepted | 2026-12-31 |
| [0009](0009-snapshot-dates-and-gold-type.md) | Separate snapshot date from computation time and identify gold ETFs | Accepted | 2026-12-31 |
| [0010](0010-skipped-rules-in-snapshot.md) | Declare skipped rules in conformity snapshots | Accepted | 2026-12-31 |
| [0011](0011-registry-hint-method.md) | Record registry bucket hints as a distinct classification method | Accepted | 2026-12-31 |
| [0012](0012-review-forcing-reasons.md) | Declare deterministic review-forcing reasons | Accepted | 2026-12-31 |
| [0013](0013-fundamentals-refresh-endpoint.md) | Expose local fundamentals refresh with explicit outcomes | Accepted | 2026-12-31 |
| [0014](0014-earnings-durability-scorecards.md) | Compute and store deterministic earnings-durability scorecards | Accepted | 2027-01-02 |
| [0015](0015-scorecard-display-and-explanations.md) | Display latest scorecards and save validated on-demand explanations | Accepted | 2027-01-02 |

## Template for a new ADR

```markdown
# ADR NNNN: Short decision title

- Status: Proposed | Accepted | Superseded by ADR NNNN
- Date: YYYY-MM-DD
- Deciders: Paul

## Context
What problem or question forced a choice? What constraints matter?

## Decision
What was decided, stated plainly enough to implement and test?

## Consequences
What becomes easier, harder, required, or forbidden because of this?

## Alternatives considered
What else was considered, and why was it not chosen?
```
