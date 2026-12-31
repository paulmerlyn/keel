import { parseEnvironment } from "../../src/config/environment.js";
import { openKeelDatabase } from "../../src/db/database.js";

try {
  process.loadEnvFile(".env");
} catch {
  // Missing .env is handled by parseEnvironment as a fail-closed configuration error.
}

try {
  const environment = parseEnvironment(process.env);
  const database = await openKeelDatabase({ dataSource: environment.KEEL_DATA_SOURCE });
  const profile = database.getActiveProfile();
  console.log(
    `Profile v${profile?.profileVersion ?? 1} seeded/read; source ${environment.KEEL_DATA_SOURCE}.`,
  );
  database.close();
} catch (error) {
  console.error(error instanceof Error ? error.message : "Profile seed failed.");
  process.exitCode = 1;
}
