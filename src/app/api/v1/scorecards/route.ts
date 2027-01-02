import { z } from "zod";
import { getEnvironment } from "@/config/environment";
import { loadSeedConfig, resolveProfileConfig, ConfigValidationError } from "@/config/loader";
import { openKeelDatabase } from "@/db/database";
import { computeScorecard } from "@/domain/fundamentals/scorecard";
import { latestPrice } from "@/domain/fundamentals/facts";
import { readCachedFundamentals } from "@/domain/fundamentals/sec";
import {
  latestScorecardsForDataset,
  scorecardMatchesProvenance,
  storeScorecard,
} from "@/domain/fundamentals/scorecard-store";
import { isSafeDeployment } from "@/guardrails/deployment";

export const dynamic = "force-dynamic";

const requestSchema = z.object({
  ticker: z.string().trim().toUpperCase().regex(/^[A-Z0-9][A-Z0-9._-]{0,23}$/),
}).strict();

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

export async function POST(request: Request): Promise<Response> {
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
      "Scorecard computation is refused because this deployment configuration is unsafe.",
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return errorResponse(400, "BAD_REQUEST", "The request body must be valid JSON.");
  }
  const parsed = requestSchema.safeParse(body);
  if (!parsed.success) {
    return errorResponse(400, "BAD_REQUEST", "A valid ticker is required.", {
      fieldErrors: parsed.error.flatten().fieldErrors,
    });
  }

  const seed = await loadSeedConfig(process.cwd());
  const database = await openKeelDatabase({ dataSource: environment.KEEL_DATA_SOURCE });
  try {
    const datasetId = datasetIdFor(environment);
    const dataset = database.db
      .prepare("SELECT source, dataset_version FROM datasets WHERE dataset_id = ?")
      .get(datasetId) as { source: "real" | "demo"; dataset_version: string } | undefined;
    if (!dataset) {
      return errorResponse(404, "NOT_FOUND", "No active dataset is available for scorecard computation.");
    }
    if (dataset.source !== environment.KEEL_DATA_SOURCE) {
      return errorResponse(403, "DATA_PROVENANCE", "The active dataset does not match the configured data source.");
    }

    const instrument = database.db
      .prepare("SELECT ticker, instrument_type FROM instruments WHERE ticker = ?")
      .get(parsed.data.ticker) as { ticker: string; instrument_type: string | null } | undefined;
    if (!instrument) {
      return errorResponse(404, "NOT_FOUND", "No instrument is registered for this ticker.");
    }

    const activeProfile = database.getActiveProfile();
    let policy = seed;
    if (activeProfile) {
      try {
        policy = resolveProfileConfig(seed, activeProfile.params);
      } catch (error) {
        if (!(error instanceof ConfigValidationError)) throw error;
        return errorResponse(503, "CONFIG_VALIDATION", "The active policy profile is invalid.", {
          issues: error.issues,
        });
      }
    }

    const profileVersion = activeProfile?.profileVersion ?? policy.profile.version;
    const fundamentals = readCachedFundamentals(database, parsed.data.ticker);
    const expectedFundamentalsSource = dataset.source === "demo" ? "demo" : "sec";
    if (fundamentals && fundamentals.source !== expectedFundamentalsSource) {
      return errorResponse(
        403,
        "DATA_PROVENANCE",
        "The cached fundamentals source does not match the active dataset.",
      );
    }

    const price = latestPrice(database, datasetId, parsed.data.ticker);
    const result = computeScorecard({
      ticker: parsed.data.ticker,
      instrumentType: instrument.instrument_type,
      sicCode: fundamentals?.sicCode ?? null,
      fundamentals,
      priceUsdCents: price.priceUsdCents,
      priceDate: price.priceDate,
      provenance: {
        source: dataset.source,
        datasetId,
        datasetVersion: dataset.dataset_version,
      },
      profileVersion,
      policyVersion: profileVersion,
      policy,
      now: new Date().toISOString(),
    });
    const scorecard = storeScorecard(database, result);
    return Response.json(scorecard, { status: 201 });
  } finally {
    database.close();
  }
}

export async function GET(): Promise<Response> {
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

  const database = await openKeelDatabase({ dataSource: environment.KEEL_DATA_SOURCE });
  try {
    const datasetId = datasetIdFor(environment);
    const dataset = database.db
      .prepare("SELECT source, dataset_version FROM datasets WHERE dataset_id = ?")
      .get(datasetId) as
      | { source: "real" | "demo"; dataset_version: string }
      | undefined;
    if (!dataset) {
      return errorResponse(404, "NOT_FOUND", "No active dataset is available for scorecard retrieval.");
    }
    if (dataset.source !== environment.KEEL_DATA_SOURCE) {
      return errorResponse(403, "DATA_PROVENANCE", "The active dataset does not match the configured data source.");
    }
    const scorecards = latestScorecardsForDataset(database, datasetId);
    if (
      scorecards.some(
        (scorecard) =>
          !scorecardMatchesProvenance(scorecard, {
            source: dataset.source,
            datasetId,
            datasetVersion: dataset.dataset_version,
          }),
      )
    ) {
      return errorResponse(403, "DATA_PROVENANCE", "A scorecard does not match the active dataset provenance.");
    }
    return Response.json({
      provenance: {
        source: dataset.source,
        datasetId,
        datasetVersion: dataset.dataset_version,
      },
      scorecards,
    });
  } finally {
    database.close();
  }
}
