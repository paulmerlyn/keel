import { openKeelDatabase } from "../../src/db/database.js";

try {
  const database = await openKeelDatabase({});
  console.log("SQLite migration 001 applied; database ready at data/keel.db.");
  database.close();
} catch (error) {
  console.error(error instanceof Error ? error.message : "SQLite migration failed.");
  process.exitCode = 1;
}
