import { randomUUID } from "node:crypto";
import type { KeelDatabase } from "@/db/database";
import type { ScorecardResult } from "./scorecard";

export type StoredScorecard = ScorecardResult & { scorecardId: string };

export function storeScorecard(
  database: KeelDatabase,
  result: ScorecardResult,
): StoredScorecard {
  const scorecardId = `${result.provenance.source === "demo" ? "scr_demo" : "scr"}_${randomUUID()}`;
  const stored: StoredScorecard = { ...result, scorecardId };
  database.db
    .prepare(
      `INSERT INTO scorecards(
        scorecard_id, dataset_id, ticker, computed_at, profile_version, policy_version,
        computation_version, status, score, traffic_light, confidence,
        confidence_inputs_json, provenance_json, tests_json, data_gaps_json, result_json
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      scorecardId,
      result.provenance.datasetId,
      result.ticker,
      result.computedAt,
      result.profileVersion,
      result.policyVersion,
      result.computationVersion,
      result.status,
      result.score,
      result.trafficLight,
      result.confidence,
      JSON.stringify(result.confidenceInputs),
      JSON.stringify(result.provenance),
      JSON.stringify(result.tests),
      JSON.stringify(result.dataGaps),
      JSON.stringify(stored),
    );
  return stored;
}

export function latestScorecard(
  database: KeelDatabase,
  datasetId: string,
  ticker: string,
): StoredScorecard | null {
  const row = database.db
    .prepare(
      `SELECT result_json
       FROM scorecards
       WHERE dataset_id = ? AND ticker = ?
       ORDER BY computed_at DESC, scorecard_id DESC
       LIMIT 1`,
    )
    .get(datasetId, ticker.trim().toUpperCase()) as { result_json: string } | undefined;
  return row ? (JSON.parse(row.result_json) as StoredScorecard) : null;
}
