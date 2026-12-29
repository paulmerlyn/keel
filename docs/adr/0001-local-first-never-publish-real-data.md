# ADR 0001: Local-first; real portfolio data is never published

- Status: Accepted
- Date: 2026-12-26
- Deciders: Paul

## Context

Keel analyzes a real personal portfolio and also needs a public demo that shows
what the software does. Exact positions, share counts, balances, account types,
exports, and snapshots are sensitive. Publishing them — even once, even by
accident — cannot be undone. A single wrong deployment setting must not be able
to turn the private local app into a public disclosure.

At the same time, a demo is useful for learning, feedback, and showing the
project. The demo does not need real data to prove the interface, rules, or AI
behavior.

## Decision

Keel is local-first. The real portfolio is used only on Paul's own computer,
normally through `localhost` (the same machine). Real portfolio data is never
published to a non-local deployment, sent to a hosted model, or committed to the
repository. This is a safety invariant: a rule that configuration cannot turn
off.

The public demo uses a separate, committed, synthetic dummy portfolio with
invented round numbers. It is labeled "Demo data" on every screen and is never
derived from real holdings, weights, balances, or accounts.

Every dataset carries provenance: where it came from, using
`source: "real" | "demo"` plus a dataset identifier and version. Non-local
deployments may serve only `source: "demo"`. Missing or ambiguous deployment
information fails closed, meaning Keel stops with an error instead of guessing.

The guardrail is defense in depth — several independent layers, built before
the first real import:

1. A build-time gate fails if a non-local deployment is configured with a
   non-demo data source.
2. A build-artifact scan fails if fingerprints of real data or secrets appear
   in the output. Fingerprints are protected hashes or CI secrets, never
   plaintext real values in the repo.
3. A runtime startup assertion refuses to start a non-local deployment with
   non-demo provenance.
4. Repository hygiene keeps real imports, databases, snapshots, backups, and
   real-data evaluation sets out of version control.
5. Configuration validation rejects any non-local plus non-demo combination.

Delayed or rounded real weights are also out of scope unless Paul makes a new
decision recorded in a superseding ADR.

## Consequences

- The demo must be designed as a first-class dummy dataset, not as a filtered
  copy of real data.
- Tests, fixtures, screenshots, prompts, examples, and documentation use dummy
  data only.
- Deployment code must treat unknown environments as unsafe.
- Some conveniences are forbidden: cloud storage for real holdings, hosted AI
  calls containing real positions, and sharing real exports for debugging.
- The guardrail tests are day-one work. They come before real data enters the
  system, not after the demo is ready.

## Alternatives considered

- **Publish delayed or rounded real weights.** Rejected for now. It still
  discloses real financial information and adds a difficult line-drawing
  problem about what is safe to reveal.
- **Rely on one deployment check.** Rejected. One wrong environment variable or
  one missed code path could publish real data. Independent layers must all
  fail together.
- **No public demo.** Safer, but loses a useful way to show and test the
  product. A dummy-only demo keeps the benefit without the disclosure.
- **Host the real app privately in the cloud.** Rejected. It moves exact
  holdings to third-party servers and creates credential, network, and account
  risks that local use avoids.
