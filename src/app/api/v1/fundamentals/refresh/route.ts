import { getEnvironment } from "@/config/environment";
import { isSafeDeployment } from "@/guardrails/deployment";
import { openKeelDatabase } from "@/db/database";
import { loadSeedConfig } from "@/config/loader";
import { refreshFundamentals } from "@/domain/fundamentals/refresh";

export const dynamic = "force-dynamic";

function errorResponse(
  status: number,
  code: string,
  message: string,
  details: Record<string, unknown> = {},
): Response {
  return Response.json({ error: { code, message, details } }, { status });
}

function datasetIdFor(environment: { KEEL_DATA_SOURCE: "real" | "demo" }): string {
  if (environment.KEEL_DATA_SOURCE === "demo") return "demo-portfolio";
  return process.env.KEEL_DATASET_ID?.trim() || "local-portfolio";
}

/**
 * Refresh SEC fundamentals for holdings that need them.
 *
 * Demo mode never calls SEC: it reports that the demo uses synthetic
 * fundamentals and returns without fetching.
 */
export async function POST(): Promise<Response> {
  let environment;
  try {
    environment = getEnvironment();
  } catch {
    return errorResponse(
      503,
      "CONFIG_VALIDATION",
      "Keel configuration could not be validated; the service is unavailable.",
    );
  }
  if (!isSafeDeployment(environment)) {
    return errorResponse(
      403,
      "FUNDAMENTALS_REFUSED",
      "Fundamentals refresh is refused because this deployment configuration is unsafe.",
    );
  }

  if (environment.KEEL_DEPLOYMENT === "non_local") {
    return errorResponse(
      403,
      "FUNDAMENTALS_REFUSED",
      "Fundamentals refresh is refused in a non-local deployment; SEC access is local-only.",
    );
  }

  if (environment.KEEL_DATA_SOURCE === "demo") {
    return Response.json({
      provenance: { source: "demo", datasetId: "demo-portfolio", datasetVersion: "1" },
      skipped: true,
      reason: "Demo mode uses synthetic fundamentals and never calls SEC.",
      fetched: 0,
      cached: 0,
      failed: 0,
      dataGaps: 0,
      outcomes: [],
    });
  }

  const config = await loadSeedConfig(process.cwd());
  const database = await openKeelDatabase({ dataSource: environment.KEEL_DATA_SOURCE });
  try {
    const activeDataset = datasetIdFor(environment);
    const summary = await refreshFundamentals(database, {
      datasetId: activeDataset,
      policy: config,
    });

    return Response.json({
      provenance: {
        source: environment.KEEL_DATA_SOURCE,
        datasetId: activeDataset,
        datasetVersion: "1",
      },
      skipped: false,
      reason: null,
      ...summary,
    });
  } finally {
    database.close();
  }
}
