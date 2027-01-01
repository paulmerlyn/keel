import { getEnvironment } from "@/config/environment";
import { openKeelDatabase } from "@/db/database";
import { reviewProgress } from "@/domain/conformity/review-progress";
import { holdingsForDataset, type HoldingRow } from "@/domain/conformity/holdings";
import { readLatestEvalInspection } from "@/domain/conformity/eval-inspection";
import { ReviewClient, type QueueItem, type ReviewProgress } from "./review-client";

export const dynamic = "force-dynamic";

function datasetIdFor(environment: { KEEL_DATA_SOURCE: "real" | "demo" }): string {
  if (environment.KEEL_DATA_SOURCE === "demo") return "demo-portfolio";
  return process.env.KEEL_DATASET_ID?.trim() || "local-portfolio";
}

export default async function ReviewPage() {
  const environment = getEnvironment();
  const database = await openKeelDatabase({ dataSource: environment.KEEL_DATA_SOURCE });
  let queue: QueueItem[] = [];
  let holdings: HoldingRow[] = [];
  let progress: ReviewProgress = {
    total: 0,
    manualLabels: 0,
    deterministic: 0,
    registryHints: 0,
    ai: 0,
    unclassified: 0,
    classifiedWeightPct: 0,
  };
  const activeDataset = datasetIdFor(environment);
  try {
    // Aggregated value per ticker across accounts, for the whole portfolio.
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
        `SELECT q.review_id, q.ticker, q.reason, q.current_bucket_id,
                q.ai_suggestion_bucket_id, q.confidence, q.evidence_json, q.counter_evidence_json,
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
      ai_suggestion_bucket_id: string | null;
      confidence: number | null;
      evidence_json: string;
      counter_evidence_json: string;
      instrument_type: string | null;
      instrument_name: string | null;
    }>;

    queue = rows
      .map((row) => {
        const value = valueByTicker.get(row.ticker) ?? 0;
        return {
          reviewId: row.review_id,
          ticker: row.ticker,
          investmentName: row.instrument_name ?? row.ticker,
          instrumentType: row.instrument_type ?? "other",
          currentBucket: row.current_bucket_id,
          reason: row.reason,
          valueUsdCents: value,
          weightPct: totalValue > 0 ? (value / totalValue) * 100 : 0,
          aiSuggestion: row.ai_suggestion_bucket_id,
          confidence: row.confidence,
          evidence: JSON.parse(row.evidence_json) as Array<{ claim: string; source: string }>,
          counterEvidence: JSON.parse(row.counter_evidence_json) as Array<{
            claim: string;
            source: string;
          }>,
        };
      })
      // Largest holdings first.
      .sort((left, right) => right.valueUsdCents - left.valueUsdCents);

    holdings = holdingsForDataset(database, activeDataset);
    progress = reviewProgress(database, activeDataset);
  } finally {
    database.close();
  }

  // Local-only eval inspection, gated to a local deployment serving real data
  // and to a report for the active dataset. Absent otherwise.
  const inspection = await readLatestEvalInspection({
    deployment: environment.KEEL_DEPLOYMENT,
    dataSource: environment.KEEL_DATA_SOURCE,
    datasetId: activeDataset,
  });

  return (
    <main className="min-h-screen bg-[#f6f7f4] px-6 py-12">
      <section className="mx-auto max-w-3xl">
        <h1 className="text-3xl font-semibold tracking-tight text-[#17231f]">Holdings</h1>
        <p className="mt-3 text-[#52615b]">
          Every holding in the portfolio, with the bucket Keel assigned and how it decided. Your
          choice is stored with its reason and always wins.
        </p>
        <ReviewClient
          initialProgress={progress}
          initialQueue={queue}
          initialHoldings={holdings}
          initialInspection={inspection}
        />
      </section>
    </main>
  );
}
