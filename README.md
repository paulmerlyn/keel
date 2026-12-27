# Keel

**A rules-based portfolio checker with AI-assisted earnings analysis.**

*Keep your portfolio on an even keel.*

Keel is a local-first application for checking a real investment portfolio against rules its owner defines, testing whether each holding's earnings are durable enough to trust, and exploring what could go wrong before it does. Deterministic code owns the numbers; local open-weights AI owns interpretation, classification, and explanation. Keel advises and explains — it never trades.

## What it does

1. **Bucket conformity and drift** — Define target ranges for portfolio buckets, a cap on the speculative tail, cash limits, and a single-name maximum. Keel measures how far the portfolio has drifted from policy, in percentage points and dollars, and explains why.
2. **Earnings-durability scorecard** — A low P/E only counts if the earnings behind it are durable. Each holding is scored on debt, cash generation, return on capital, earnings stability, and valuation against its own history and peers, with evidence cited from SEC filings.
3. **Stress-test studio** — Preset and natural-language scenarios (an AI capex slowdown, rates up 100bp, multiple compression) translated into editable structured shocks, with dollar impact, post-shock bucket weights, and top loss contributors.
4. **Action queue** — Buy / trim / sell / hold decision cards, each with its triggering rule, cited evidence, the strongest counterargument, and what would change the conclusion. The owner approves, rejects, or defers; Keel learns from the reasons.
5. **Watchlist discovery** — A periodic screen for quality-at-a-reasonable-price candidates that would improve the portfolio's balance, each with a bear case and entry triggers.

## Design principles

- **Local-first, private by construction.** Real holdings, balances, and account data never leave the owner's machine. All model inference runs locally (Ollama with open-weights models). A public demo, if published, runs only on a synthetic dummy portfolio, enforced by build-time, artifact-scan, and runtime checks that fail closed.
- **Deterministic code owns the numbers.** The LLM never does arithmetic, never executes trades, and never makes a claim without cited evidence and a confidence level. Stale data blocks recommendations.
- **Everything tunable is configuration.** Bucket weights, recommendation assertiveness, watchlist constraints, model choice, and freshness thresholds live in a versioned, schema-validated config with preview-before-apply, audit logging, and rollback. Safety invariants — no trade execution, no real data to hosted models, no evidence-free claims — are not tunable.
- **Documentation before code.** The Technical Requirements Document (see `docs/trd/`) is the version of record for architecture, AI integration points, APIs, and acceptance criteria.

## Technology

- **TypeScript** for the product: React/Next.js UI, API, domain engines (conformity, stress, action queue), LLM orchestration, and typed SQLite access. Phase 1 is a TypeScript-only vertical slice.
- **Python** for the AI/data laboratory, introduced in Phase 2: SEC EDGAR/XBRL ingestion, embeddings and retrieval, screening, and the evaluation harness.
- **SQLite** (persistent file, WAL mode, migrations, timestamped local backups) with sqlite-vec for embedding search. No database server, no cloud database for real data.
- **Ollama** with open-weights models sized for a 32 GB Apple Silicon laptop: a 27B/31B-class primary model, a fast 9–12B model, and a small embedding model. Model choice is configuration, not code.

## Status

Phase 0: documentation. The TRD is under review; bucket conformity is the first build target. Subsequent design documents will be written in Markdown under `docs/`.

## Documentation

- `docs/trd/keel-portfolio-trd.pdf` — Technical Requirements Document: architecture schematics, sequence diagrams, AI integration points, API specification, parameter registry, and acceptance criteria.
