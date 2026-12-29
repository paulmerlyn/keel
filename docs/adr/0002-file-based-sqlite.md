# ADR 0002: Persistent file-based SQLite

- Status: Accepted
- Date: 2026-12-26
- Deciders: Paul

## Context

Keel needs durable storage for imported positions, snapshots, configuration
profiles and audit history, classifications, cached market and filing data,
embeddings, scorecards, action cards, decisions, watchlist items, and
evaluation runs. The data is small, single-user, and relational: accounts have
positions, snapshots have classifications, and cards link to evidence.

SQLite is sometimes mistaken for a temporary in-memory database. It can run in
`:memory:` mode for tests, where data disappears when the process exits, but
that is not Keel's mode for real data. Keel needs persistence across restarts,
simple backup, and no separate database server to operate.

## Decision

Keel stores real data in a persistent SQLite database file on Paul's computer,
planned as `data/keel.db` in a gitignored local data directory. The database
uses write-ahead logging (WAL), which helps durability and lets readers work
while a write is in progress. Schema migrations exist from day one. Automatic
timestamped local backups are planned, with cadence, retention, and path as
configuration parameters.

The `sqlite-vec` extension is the planned way to store and search filing
embeddings. Embeddings are number lists that place passages with similar
meaning near each other; Keel's filing collection is small enough for this
approach.

The public demo does not connect to the real database. It uses the committed
dummy fixture or a bundled read-only dummy database, with no real-data
credentials or connection string to misconfigure.

## Consequences

- Importing data, quitting, and reopening later must show the same data.
- Backup is mainly copying one database file, plus keeping raw imports and
  configuration exports as specified in the runbook.
- There is no database container, port, volume, or cloud account to manage.
- Migrations, restart persistence, and backup/restore must be tested early.
- The database file, WAL sidecar files, backups, raw imports, and snapshots
  are never committed.
- If Keel later becomes multi-user or needs many simultaneous writers, this
  decision should be revisited in a new ADR.

## Alternatives considered

- **In-memory SQLite for real data.** Rejected. It is ephemeral by design and
  suitable only for tests or throwaway experiments.
- **Dockerized Postgres.** Deferred, not rejected forever. Postgres is a good
  upgrade path for multi-user use, many concurrent writers, or a deliberate
  learning goal. For a single-user local app it adds infrastructure before it
  adds value.
- **MongoDB, local or Dockerized.** Rejected. Keel's domain is relational, and
  a document model would force joins and consistency rules into application
  code.
- **Cloud database such as MongoDB Atlas.** Rejected for real data. Exact
  holdings on third-party servers would violate ADR 0001. No setting may enable
  this.
- **Plain JSON files for everything.** Rejected for the main store. Files are
  useful for the dummy fixture and configuration seed/export, but queries,
  transactions, migrations, audit history, and embeddings need a database.
