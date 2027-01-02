import { getEnvironment } from "@/config/environment";
import { loadSeedConfig, resolveProfileConfig } from "@/config/loader";
import { openKeelDatabase } from "@/db/database";
import { reviewProgress } from "@/domain/conformity/review-progress";
import { holdingsForDataset, type HoldingRow } from "@/domain/conformity/holdings";
import { readLatestEvalInspection } from "@/domain/conformity/eval-inspection";
import {
  latestScorecardsForDataset,
  scorecardMatchesProvenance,
  type ScorecardWithExplanation,
} from "@/domain/fundamentals/scorecard-store";
import { AI10_PROMPT_VERSION } from "@/domain/fundamentals/scorecard-explanation";
import { ReviewClient, type QueueItem, type ReviewProgress } from "./review-client";

export const dynamic = "force-dynamic";

function datasetIdFor(environment: { KEEL_DATA_SOURCE: "real" | "demo" }): string {
  if (environment.KEEL_DATA_SOURCE === "demo") return "demo-portfolio";
  return process.env.KEEL_DATASET_ID?.trim() || "local-portfolio";
}

export default async function ReviewPage() {
  const environment = getEnvironment();
  const seed = await loadSeedConfig(process.cwd());
  const database = await openKeelDatabase({ dataSource: environment.KEEL_DATA_SOURCE });
  let queue: QueueItem[] = [];
  let holdings: HoldingRow[] = [];
  let scorecards: ScorecardWithExplanation[] = [];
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
  let explanationPolicy = seed;
  try {
    const activeProvenance = database.db
      .prepare("SELECT source, dataset_version FROM datasets WHERE dataset_id = ?")
      .get(activeDataset) as
      | { source: "real" | "demo"; dataset_version: string }
      | undefined;
    if (!activeProvenance || activeProvenance.source !== environment.KEEL_DATA_SOURCE) {
      throw new Error("The active dataset does not match the configured data source.");
    }
    const activeProfile = database.getActiveProfile();
    if (activeProfile) {
      explanationPolicy = resolveProfileConfig(seed, activeProfile.params);
    }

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
    scorecards = latestScorecardsForDataset(database, activeDataset);
    if (
      scorecards.some(
        (scorecard) =>
          !scorecardMatchesProvenance(scorecard, {
            source: activeProvenance.source,
            datasetId: activeDataset,
            datasetVersion: activeProvenance.dataset_version,
          }),
      )
    ) {
      throw new Error("A stored scorecard does not match the active dataset provenance.");
    }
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
    <section className="page-content">
      <h1 className="page-heading">Holdings</h1>
      <p className="page-intro">
        Every holding in the portfolio, with the bucket Keel assigned and how it decided. Your
        choice is stored with its reason and always wins.
      </p>
      <ReviewClient
        initialProgress={progress}
        initialQueue={queue}
        initialHoldings={holdings}
        initialScorecards={scorecards}
        initialInspection={inspection}
        explanationConcurrency={explanationPolicy.ai.explanationQueueConcurrency}
        explanationModel={seed.ai.model.fast}
        explanationPromptVersion={explanationPolicy.ai.promptVersions.ai10 ?? AI10_PROMPT_VERSION}
      />
    </section>
  );
}
