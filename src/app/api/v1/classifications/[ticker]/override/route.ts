import { randomUUID } from "node:crypto";
import { getEnvironment } from "@/config/environment";
import { isSafeDeployment } from "@/guardrails/deployment";
import { openKeelDatabase } from "@/db/database";
import { createSnapshot } from "@/domain/conformity/snapshot";
import type { BucketId } from "@/domain/conformity/engine";

export const dynamic = "force-dynamic";

const BUCKETS: BucketId[] = [
  "fits_preference",
  "quality_expensive",
  "diversifiers",
  "speculative_tail",
  "cash",
  "unclassified",
];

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

export async function POST(
  request: Request,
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
      "CLASSIFICATION_REFUSED",
      "Classification overrides are refused because this deployment configuration is unsafe.",
    );
  }

  const { ticker } = await context.params;
  if (!/^[A-Z][A-Z0-9.\-]{0,14}$/.test(ticker)) {
    return errorResponse(422, "VALIDATION_FAILED", "The ticker is not valid.", {
      fields: [{ parameter: "ticker", message: "Must match the ticker pattern." }],
    });
  }

  let body: { bucket?: unknown; reason?: unknown; rememberAsEvalLabel?: unknown };
  try {
    body = await request.json();
  } catch {
    return errorResponse(400, "BAD_REQUEST", "The request could not be read.");
  }

  const bucket = body.bucket;
  const rawReason = body.reason;
  if (typeof bucket !== "string" || !BUCKETS.includes(bucket as BucketId)) {
    return errorResponse(422, "VALIDATION_FAILED", "The bucket is not valid.", {
      fields: [{ parameter: "bucket", message: "Must be a known bucket id." }],
    });
  }
  // The reason is optional for a one-click label; when given it must be sane.
  if (rawReason !== undefined && rawReason !== null && typeof rawReason !== "string") {
    return errorResponse(422, "VALIDATION_FAILED", "The reason is not valid.", {
      fields: [{ parameter: "reason", message: "Must be text." }],
    });
  }
  const reason = typeof rawReason === "string" ? rawReason.trim() : "";
  if (reason.length > 1000) {
    return errorResponse(422, "VALIDATION_FAILED", "The reason is too long.", {
      fields: [{ parameter: "reason", message: "Must be 1000 characters or fewer." }],
    });
  }

  const database = await openKeelDatabase({ dataSource: environment.KEEL_DATA_SOURCE });
  try {
    const activeDataset = datasetIdFor(environment);
    const instrument = database.db
      .prepare("SELECT ticker FROM instruments WHERE ticker = ?")
      .get(ticker) as { ticker: string } | undefined;
    if (!instrument) {
      return errorResponse(404, "NOT_FOUND", "No such instrument exists.");
    }

    const now = new Date().toISOString();
    const previous = database.db
      .prepare(
        "SELECT bucket_id FROM classifications WHERE dataset_id = ? AND ticker = ? AND effective_to IS NULL",
      )
      .get(activeDataset, ticker) as { bucket_id: BucketId } | undefined;

    const overrideId = `ovr_${randomUUID()}`;
    database.db
      .prepare(
        `UPDATE classification_overrides SET superseded_at = ?
         WHERE dataset_id = ? AND ticker = ? AND superseded_at IS NULL`,
      )
      .run(now, activeDataset, ticker);

    database.db
      .prepare(
        `INSERT INTO classification_overrides(
          override_id, dataset_id, ticker, bucket_id, reason, previous_bucket_id,
          previous_ai_bucket_id, previous_ai_confidence, remember_as_eval_label,
          effective_from, expires_at, superseded_at, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, NULL, NULL, ?, ?, NULL, NULL, ?)`,
      )
      .run(
        overrideId,
        activeDataset,
        ticker,
        bucket,
        reason,
        previous?.bucket_id ?? null,
        body.rememberAsEvalLabel === false ? 0 : 1,
        now,
        now,
      );

    database.db
      .prepare(
        `UPDATE classifications SET effective_to = ?
         WHERE dataset_id = ? AND ticker = ? AND effective_to IS NULL`,
      )
      .run(now, activeDataset, ticker);

    database.db
      .prepare(
        `INSERT INTO classifications(
          classification_id, ticker, dataset_id, bucket_id, method, confidence,
          evidence_json, counter_evidence_json, model, prompt_version, ai_call_id,
          effective_from, effective_to, created_at
        ) VALUES (?, ?, ?, ?, 'user_override', NULL, ?, '[]', NULL, NULL, NULL, ?, NULL, ?)`,
      )
      .run(
        `cls_${randomUUID()}`,
        ticker,
        activeDataset,
        bucket,
        JSON.stringify([{ claim: "A user override is in effect for this ticker.", source: "user_override" }]),
        now,
        now,
      );

    database.db
      .prepare(
        `UPDATE classification_review_queue
         SET status = 'resolved', resolved_at = ?, resolved_by_override_id = ?
         WHERE dataset_id = ? AND ticker = ? AND status = 'open'`,
      )
      .run(now, overrideId, activeDataset, ticker);

    const snapshot = await createSnapshot(database, {
      datasetId: activeDataset,
      root: process.cwd(),
    });

    const auditId = `${environment.KEEL_DATA_SOURCE === "demo" ? "aud_demo" : "aud"}_${randomUUID()}`;
    database.db
      .prepare(
        `INSERT INTO audit_log(
          audit_id, event_type, dataset_id, actor, entity_type, entity_id, summary, details_json, idempotency_key, created_at
        ) VALUES (?, 'classification_override', ?, 'local_user', 'ticker', ?, ?, ?, NULL, ?)`,
      )
      .run(
        auditId,
        activeDataset,
        ticker,
        `Set ${ticker} to ${bucket} by user override.`,
        JSON.stringify({ bucket, previousBucket: previous?.bucket_id ?? null }),
        now,
      );

    return Response.json({
      ticker,
      bucket,
      method: "user_override",
      previousAiSuggestion: null,
      rememberedAsEvalLabel: body.rememberAsEvalLabel !== false,
      snapshotId: snapshot.snapshotId,
      auditId,
    });
  } finally {
    database.close();
  }
}
