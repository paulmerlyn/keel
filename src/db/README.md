# Database

This is Keel's persistent SQLite foundation. It uses Node 26's `node:sqlite`,
WAL mode, foreign-key enforcement, numbered migrations, and profile-v1 seeding.
A local database is `data/keel.db`; demo configuration uses
`data/keel-demo.db`. No CSV import or portfolio calculation exists here.
