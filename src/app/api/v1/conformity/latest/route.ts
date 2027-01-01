import { getEnvironment } from "@/config/environment";
import { isSafeDeployment } from "@/guardrails/deployment";
import { openKeelDatabase } from "@/db/database";
import { loadSeedConfig } from "@/config/loader";
import { latestSnapshot } from "@/domain/conformity/snapshot";
import { explainSnapshot } from "@/domain/conformity/explanation";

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

export async function GET(request: Request): Promise<Response> {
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
      "CONFORMITY_REFUSED",
      "Conformity is refused because this deployment configuration is unsafe.",
    );
  }

  const url = new URL(request.url);
  const explain = url.searchParams.get("explain") === "true";

  const database = await openKeelDatabase({ dataSource: environment.KEEL_DATA_SOURCE });
  try {
    const snapshot = latestSnapshot(database, datasetIdFor(environment));
    if (!snapshot) {
      return errorResponse(404, "NOT_FOUND", "No conformity snapshot exists yet.");
    }

    let explanation = null;
    let aiStatus: "available" | "unavailable" | "not_requested" | "degraded" = "not_requested";
    let aiUnavailableReason: string | null = null;
    let fixHint: string | null = null;

    if (explain) {
      const config = await loadSeedConfig(process.cwd());
      const result = await explainSnapshot(snapshot, {
        model: config.ai.model.fast,
        root: process.cwd(),
      });
      explanation = result.explanation;
      aiStatus = result.aiStatus;
      aiUnavailableReason = result.aiUnavailableReason;
      fixHint = result.fixHint;
    }

    return Response.json({
      snapshotId: snapshot.snapshotId,
      asOf: snapshot.asOfAt,
      computedAt: snapshot.computedAt,
      provenance: snapshot.provenance,
      profileVersion: snapshot.profileVersion,
      policyVersion: snapshot.policyVersion,
      score: snapshot.score,
      totalValueUsdCents: snapshot.totalValueUsdCents,
      buckets: snapshot.buckets,
      violations: snapshot.violations,
      drift: snapshot.drift,
      skippedRules: snapshot.skippedRules,
      explanation,
      aiStatus,
      aiUnavailableReason,
      fixHint,
    });
  } finally {
    database.close();
  }
}
