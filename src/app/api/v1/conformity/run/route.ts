import { getEnvironment } from "@/config/environment";
import { isSafeDeployment } from "@/guardrails/deployment";
import { openKeelDatabase } from "@/db/database";
import { loadSeedConfig } from "@/config/loader";
import { createSnapshot } from "@/domain/conformity/snapshot";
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
      "CONFORMITY_REFUSED",
      "Conformity is refused because this deployment configuration is unsafe.",
    );
  }

  let body: { profileVersion?: number; compareToSnapshotId?: string; explain?: boolean } = {};
  try {
    const text = await request.text();
    if (text.trim() !== "") body = JSON.parse(text);
  } catch {
    return errorResponse(400, "BAD_REQUEST", "The request could not be read.");
  }

  const database = await openKeelDatabase({ dataSource: environment.KEEL_DATA_SOURCE });
  try {
    const snapshot = await createSnapshot(database, {
      datasetId: datasetIdFor(environment),
      profileVersion: body.profileVersion,
      compareToSnapshotId: body.compareToSnapshotId ?? null,
      root: process.cwd(),
    });

    let explanation = null;
    let aiStatus: "available" | "unavailable" | "not_requested" | "degraded" = "not_requested";
    let aiUnavailableReason: string | null = null;
    let fixHint: string | null = null;

    if (body.explain) {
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

    return Response.json(
      {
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
      },
      { status: 201 },
    );
  } finally {
    database.close();
  }
}
