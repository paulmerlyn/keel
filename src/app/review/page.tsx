import { getEnvironment } from "@/config/environment";
import { openKeelDatabase } from "@/db/database";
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
  let progress: ReviewProgress = { labeled: 0, total: 0, classifiedWeightPct: 0 };
  try {
    const activeDataset = datasetIdFor(environment);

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
        };
      })
      // Largest holdings first.
      .sort((left, right) => right.valueUsdCents - left.valueUsdCents);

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

    progress = {
      labeled: classifiedTickers.size,
      total: valueRows.length,
      classifiedWeightPct: totalValue > 0 ? (classifiedValue / totalValue) * 100 : 0,
    };
  } finally {
    database.close();
  }

  return (
    <main className="min-h-screen bg-[#f6f7f4] px-6 py-12">
      <section className="mx-auto max-w-3xl">
        <h1 className="text-3xl font-semibold tracking-tight text-[#17231f]">Review holdings</h1>
        <p className="mt-3 text-[#52615b]">
          Holdings Keel could not classify are waiting for your decision. Your choice is stored
          with its reason and always wins.
        </p>
        <ReviewClient initialProgress={progress} initialQueue={queue} />
      </section>
    </main>
  );
}
