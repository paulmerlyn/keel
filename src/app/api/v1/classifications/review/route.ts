import { getEnvironment } from "@/config/environment";
import { isSafeDeployment } from "@/guardrails/deployment";
import { openKeelDatabase } from "@/db/database";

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
      "CLASSIFICATION_REFUSED",
      "Classification review is refused because this deployment configuration is unsafe.",
    );
  }

  const database = await openKeelDatabase({ dataSource: environment.KEEL_DATA_SOURCE });
  try {
    const activeDataset = datasetIdFor(environment);

    const valueRows = database.db
      .prepare(
        `SELECT p.ticker AS ticker, SUM(p.market_value_usd_cents) AS value
         FROM positions p
         JOIN imports im ON im.import_id = p.import_id
         WHERE p.dataset_id = ? AND im.status = 'committed'
         GROUP BY p.ticker`,
      )
      .all(activeDataset) as Array<{ ticker: string; value: number }>;
    const valueByTicker = new Map(valueRows.map((row) => [row.ticker, row.value]));
    const totalValue = valueRows.reduce((sum, row) => sum + row.value, 0);

    const rows = database.db
      .prepare(
        `SELECT q.review_id, q.ticker, q.reason, q.current_bucket_id, q.confidence,
                q.auto_accept_threshold, q.evidence_json, q.counter_evidence_json, q.created_at,
                i.instrument_type, i.name AS instrument_name
         FROM classification_review_queue q
         LEFT JOIN instruments i ON i.ticker = q.ticker
         WHERE q.dataset_id = ? AND q.status = 'open'
         ORDER BY q.created_at ASC`,
      )
      .all(activeDataset) as Array<{
      review_id: string;
      ticker: string;
      reason: string;
      current_bucket_id: string;
      confidence: number | null;
      auto_accept_threshold: number;
      evidence_json: string;
      counter_evidence_json: string;
      created_at: string;
      instrument_type: string | null;
      instrument_name: string | null;
    }>;

    const classifiedRows = database.db
      .prepare(
        `SELECT c.ticker AS ticker
         FROM classifications c
         WHERE c.dataset_id = ? AND c.effective_to IS NULL AND c.bucket_id <> 'unclassified'`,
      )
      .all(activeDataset) as Array<{ ticker: string }>;
    const classifiedTickers = new Set(classifiedRows.map((row) => row.ticker));
    const classifiedValue = valueRows
      .filter((row) => classifiedTickers.has(row.ticker))
      .reduce((sum, row) => sum + row.value, 0);

    const provenanceRow = database.db
      .prepare("SELECT source, dataset_version FROM datasets WHERE dataset_id = ?")
      .get(activeDataset) as { source: "real" | "demo"; dataset_version: string } | undefined;

    return Response.json({
      provenance: {
        source: provenanceRow?.source ?? environment.KEEL_DATA_SOURCE,
        datasetId: activeDataset,
        datasetVersion: provenanceRow?.dataset_version ?? "1",
      },
      progress: {
        labeled: classifiedTickers.size,
        total: valueRows.length,
        classifiedWeightPct: totalValue > 0 ? (classifiedValue / totalValue) * 100 : 0,
      },
      queue: rows
        .map((row) => {
          const value = valueByTicker.get(row.ticker) ?? 0;
          return {
            reviewId: row.review_id,
            ticker: row.ticker,
            investmentName: row.instrument_name ?? row.ticker,
            instrumentType: row.instrument_type ?? "other",
            currentBucket: row.current_bucket_id,
            aiSuggestion: null,
            confidence: row.confidence,
            autoAcceptThreshold: row.auto_accept_threshold,
            evidence: JSON.parse(row.evidence_json) as unknown[],
            counterEvidence: JSON.parse(row.counter_evidence_json) as unknown[],
            model: null,
            promptVersion: null,
            reason: row.reason,
            valueUsdCents: value,
            weightPct: totalValue > 0 ? (value / totalValue) * 100 : 0,
            createdAt: row.created_at,
          };
        })
        .sort((left, right) => right.valueUsdCents - left.valueUsdCents),
      nextCursor: null,
    });
  } finally {
    database.close();
  }
}
