# ADR 0003: TypeScript product, Python AI/data lab, no third language

- Status: Accepted
- Date: 2026-12-26
- Deciders: Paul

## Context

Keel is both a product Paul will use and a project for building AI skills.
Paul's strongest language is TypeScript, he is happy working in Python, and he
is adept at hosting web apps on Vercel. The project needs a web interface, API,
domain rules, configuration validation, model orchestration, filing ingestion,
financial-statement parsing, embeddings, screening, and evaluation tooling.

Adding another language would create another ecosystem to learn and maintain.
The split should put each job where the libraries and learning value are
strongest, without making Phase 1 wait for the full AI/data stack.

## Decision

Keel uses two languages, roughly 80 percent TypeScript and 20 percent Python.
No third implementation language is introduced without a new ADR.

TypeScript owns the product:

- React/Next.js user interface and API;
- domain logic for conformity, drift, stress tests, and the action queue;
- configuration registry, validation, preview, apply, and rollback;
- large language model (LLM) orchestration, prompts, tools, and structured
  output validation;
- typed SQLite access; and
- the Phase 1 portfolio CSV importer.

Python owns the AI/data laboratory from Phase 2:

- SEC EDGAR ingestion and XBRL parsing;
- filing chunking, embeddings, and retrieval experiments;
- deterministic financial ratios;
- screening;
- the evaluation harness and golden datasets; and
- notebooks for exploration before ideas graduate into the app.

Phase 1 is a TypeScript-only vertical slice. The Python worker is introduced in
Phase 2, when filings, embeddings, and evaluations make its advantage real.
The boundary between the languages is a small typed contract: shared JSON
Schemas, SQLite, and/or a tiny FastAPI service. The Phase 1 CSV importer emits
the same normalized records and provenance that Python ingestion will use later,
so the handoff does not require a redesign.

Arithmetic is deterministic wherever it lives. Moving a calculation between
TypeScript and Python never moves it into the model.

## Consequences

- Phase 1 can ship bucket conformity without running a Python process.
- Shared schemas become important contracts and need contract tests.
- The repo has two toolchains, so setup and CI must stay simple and documented.
- Python notebooks are for exploration; production behavior must graduate into
  tested code and documented contracts.
- A pure AI-learning project might be Python-first. Keel's combined product and
  AI goal favors TypeScript for the product surface and Python for depth.

## Alternatives considered

- **TypeScript only.** Possible, but weaker for data, machine-learning, and
  evaluation tooling, and it would give up useful Python learning.
- **Python only.** Strong for AI/data work, but weaker for Paul's product
  strengths, the web interface, and the Vercel demo path.
- **Java, Go, or Rust.** Technically viable, but no AI-ecosystem or learning
  advantage for this project; each would add new-ecosystem cost.
- **Python sidecar from day one.** Rejected. It would slow the first usable
  slice before Phase 1 needs filing ingestion or embeddings.
