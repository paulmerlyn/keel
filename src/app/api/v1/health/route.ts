import { EnvironmentConfigurationError, getEnvironment } from "@/config/environment";
import { isSafeDeployment } from "@/guardrails/deployment";

export const dynamic = "force-dynamic";

export async function GET(): Promise<Response> {
  try {
    const environment = getEnvironment();
    if (!isSafeDeployment(environment)) {
      return configurationError(
        "Non-local deployments may use demo data only; real data is refused.",
      );
    }

    return Response.json({
      status: "ok",
      deployment: environment.KEEL_DEPLOYMENT,
      dataSource: environment.KEEL_DATA_SOURCE,
      checkedAt: new Date().toISOString(),
    });
  } catch (error) {
    const message =
      error instanceof EnvironmentConfigurationError
        ? error.message
        : "Keel configuration could not be validated; the service is unavailable.";
    return configurationError(message);
  }
}

function configurationError(message: string): Response {
  return Response.json(
    {
      error: {
        code: "CONFIG_VALIDATION",
        message,
      },
    },
    { status: 503 },
  );
}
