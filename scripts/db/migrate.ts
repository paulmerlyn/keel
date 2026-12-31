import { openKeelDatabase } from "../../src/db/database.js";

try {
  const database = await openKeelDatabase({});
  const version = await database.migrate();
  console.log(`SQLite migrations applied through version ${version}; database ready at data/keel.db.`);
  database.close();
} catch (error) {
  console.error(error instanceof Error ? error.message : "SQLite migration failed.");
  process.exitCode = 1;
}
