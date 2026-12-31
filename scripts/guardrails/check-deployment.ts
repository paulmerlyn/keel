import {
  EnvironmentConfigurationError,
  parseEnvironment,
} from "../../src/config/environment.js";

try {
  process.loadEnvFile(".env");
} catch {
  // Missing .env is handled by Zod; CI/CD can pass values directly.
}

export function checkDeployment(
  values: Record<string, string | undefined> = process.env,
): { ok: true } | { ok: false; message: string } {
  try {
    const environment = parseEnvironment(values);
    if (
      environment.KEEL_DEPLOYMENT === "non_local" &&
      environment.KEEL_DATA_SOURCE !== "demo"
    ) {
      return {
        ok: false,
        message:
          "Build refused: non_local deployment requires demo data.",
      };
    }
    return { ok: true };
  } catch (error) {
    if (error instanceof EnvironmentConfigurationError) {
      return { ok: false, message: `Build refused: ${error.message}` };
    }
    return {
      ok: false,
      message: "Build refused: deployment configuration could not be validated.",
    };
  }
}

const result = checkDeployment();
if (!result.ok) {
  console.error(result.message);
  process.exitCode = 1;
} else {
  console.log("Deployment guardrail: clean demo-safe configuration.");
}
