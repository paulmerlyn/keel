import { EnvironmentConfigurationError, parseEnvironment } from "../../src/config/environment.js";
import { assertStartupSafe, StartupGuardrailError } from "../../src/guardrails/startup.js";

try {
  process.loadEnvFile(".env");
} catch {
  // Missing .env is handled by Zod validation below.
}

try {
  const environment = parseEnvironment(process.env);
  assertStartupSafe(environment, {
    source: "demo",
    datasetId: "demo-portfolio",
    datasetVersion: "1",
  });
  console.log("Runtime startup guardrail passed for the clean demo configuration.");
} catch (error) {
  if (error instanceof EnvironmentConfigurationError || error instanceof StartupGuardrailError) {
    console.error(`Runtime startup refused: ${error.message}`);
  } else {
    console.error("Runtime startup refused: configuration or provenance could not be validated.");
  }
  process.exitCode = 1;
}
