# ADR 0006: No Redis; Ollama is the runtime, LM Studio is optional

- Status: Accepted
- Date: 2026-12-28
- Deciders: Paul

## Context

Keel caches prices, filings, embeddings, and past model results. Redis is a
popular in-memory cache program for busy multi-user systems: it keeps data in
random-access memory (RAM) and serves it very quickly to many programs at once.
Keel is a single-user local app, and its cached items are records that should
survive restart and remain auditable.

Keel also needs a local model runtime: the program that loads open-weights
models and answers Keel's API calls. Ollama is built to be called by other
software. LM Studio is a graphical app for browsing, downloading, chatting
with, and inspecting local models. The two keep separate model stores, so a
model downloaded for one does not automatically serve the other.

## Decision

Keel does not use Redis — not instead of SQLite, and not in addition to it.
Caches live in SQLite tables with a fetched-at timestamp and a time-to-live
(TTL) column: how long a cached copy may be reused before Keel refreshes it.
Old rows can remain for audit where the data dictionary requires it.

Ollama is Keel's programmatic local runtime. Keel calls it through a local API,
with provider, model, temperature, context size, and output schema selected by
configuration for each AI point. The same calls can be run by evaluation
scripts and automated checks without a human clicking in a graphical interface.

LM Studio is an optional learning sandbox, not a Keel dependency. Paul may use
it to audition models and build intuition about size, quantization, and answer
quality. Anything that looks promising there still has to pass Keel's
evaluations in Ollama before it earns a place in configuration.

Specific primary, fast, and embedding models are chosen by evaluations on
Paul's computer and recorded in configuration. A model swap is a settings change
plus an evaluation run, never a code rewrite.

When the local model cannot answer — Ollama stopped or crashed, model not
downloaded or still loading, out of memory, wrong configured name, or computer
asleep — Keel shows deterministic content with an "AI unavailable" state, a
plain-language reason, and a fix hint. It never invents replacement text.

## Consequences

- There is one local data store to back up and one model runtime to configure.
- Cache expiry is explicit in the schema and testable.
- Evaluation scripts can compare candidate models sequentially with identical
  prompts, settings, and scoring.
- Using both Ollama and LM Studio can duplicate large model downloads. Disk is
  manageable if losers are deleted, but the duplication is a real housekeeping
  cost, not a reason to make Keel depend on the graphical app.
- Redis can be revisited only for a named trigger: multi-user scale, a measured
  latency problem SQLite cannot solve, or a deliberate learning goal recorded
  in a new ADR.

## Alternatives considered

- **Redis instead of SQLite.** Rejected. Redis is in-memory by design and would
  reintroduce ephemerality for data Keel needs to keep.
- **Redis in addition to SQLite.** Rejected for now. It adds a server process
  or container and a second source of truth to solve a latency problem Keel does
  not have.
- **LM Studio as Keel's runtime.** Rejected. Its strength is interactive use by
  a human, not reproducible scripted calls, configuration-driven model
  selection, and automated evaluation.
- **Hosted models for real data.** Rejected by ADR 0001 and ADR 0005. Hosted
  open-weights models may be used only with dummy demo data.
- **In-process model loading inside the web app.** Rejected. A separate local
  runtime keeps model lifecycle, memory, and configuration concerns out of the
  product code.
