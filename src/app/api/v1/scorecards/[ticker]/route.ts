import { z } from "zod";
import { getEnvironment } from "@/config/environment";
import { openKeelDatabase } from "@/db/database";
import {
  latestScorecard,
  scorecardMatchesProvenance,
} from "@/domain/fundamentals/scorecard-store";
import { isSafeDeployment } from "@/guardrails/deployment";

export const dynamic = "force-dynamic";

const tickerSchema = z.string().trim().toUpperCase().regex(/^[A-Z0-9][A-Z0-9._-]{0,23}$/);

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

export async function GET(
  _request: Request,
  context: { params: Promise<{ ticker: string }> },
): Promise<Response> {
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
      "SCORECARD_REFUSED",
      "Scorecard access is refused because this deployment configuration is unsafe.",
    );
  }

  const params = await context.params;
  const parsedTicker = tickerSchema.safeParse(params.ticker);
  if (!parsedTicker.success) {
    return errorResponse(400, "BAD_REQUEST", "A valid ticker is required.");
  }

  const database = await openKeelDatabase({ dataSource: environment.KEEL_DATA_SOURCE });
  try {
    const datasetId = datasetIdFor(environment);
    const dataset = database.db
      .prepare("SELECT source, dataset_version FROM datasets WHERE dataset_id = ?")
      .get(datasetId) as { source: "real" | "demo"; dataset_version: string } | undefined;
    if (!dataset) {
      return errorResponse(404, "NOT_FOUND", "No active dataset is available for scorecard retrieval.");
    }
    if (dataset.source !== environment.KEEL_DATA_SOURCE) {
      return errorResponse(403, "DATA_PROVENANCE", "The active dataset does not match the configured data source.");
    }
    const scorecard = latestScorecard(database, datasetId, parsedTicker.data);
    if (!scorecard) {
      return errorResponse(404, "NOT_FOUND", "No scorecard exists for this ticker.");
    }
    if (
      !scorecardMatchesProvenance(scorecard, {
        source: dataset.source,
        datasetId,
        datasetVersion: dataset.dataset_version,
      })
    ) {
      return errorResponse(403, "DATA_PROVENANCE", "The scorecard does not match the active dataset provenance.");
    }
    return Response.json(scorecard);
  } finally {
    database.close();
  }
}
