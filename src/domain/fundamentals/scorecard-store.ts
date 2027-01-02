import { randomUUID } from "node:crypto";
import type { KeelDatabase } from "@/db/database";
import type { ScorecardResult } from "./scorecard";

export type StoredScorecard = ScorecardResult & { scorecardId: string };

export function scorecardMatchesProvenance(
  scorecard: Pick<ScorecardResult, "provenance">,
  expected: Pick<ScorecardResult["provenance"], "source" | "datasetId" | "datasetVersion">,
): boolean {
  return (
    scorecard.provenance?.source === expected.source &&
    scorecard.provenance?.datasetId === expected.datasetId &&
    scorecard.provenance?.datasetVersion === expected.datasetVersion
  );
}

export interface StoredScorecardExplanation {
  scorecardId: string;
  text: string;
  source: "ai" | "template";
  model: string | null;
  promptVersion: string | null;
  citedFactIds: string[];
  numbersVerified: boolean;
  generatedAt: string;
  aiUnavailableReason: string | null;
  fixHint: string | null;
  auditId: string | null;
}

export type ScorecardWithExplanation = StoredScorecard & {
  explanation: StoredScorecardExplanation | null;
};

export type ScorecardExplanationInput = Omit<
  StoredScorecardExplanation,
  "generatedAt" | "auditId"
> & {
  generatedAt: string;
  auditId: string | null;
};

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

export function latestScorecardsForDataset(
  database: KeelDatabase,
  datasetId: string,
): ScorecardWithExplanation[] {
  const rows = database.db
    .prepare(
      `SELECT current.result_json,
              explanation.text AS explanation_text,
              explanation.source AS explanation_source,
              explanation.model AS explanation_model,
              explanation.prompt_version AS explanation_prompt_version,
              explanation.cited_fact_ids_json AS explanation_cited_fact_ids_json,
              explanation.numbers_verified AS explanation_numbers_verified,
              explanation.created_at AS explanation_created_at,
              explanation.ai_unavailable_reason AS explanation_ai_unavailable_reason,
              explanation.fix_hint AS explanation_fix_hint,
              explanation.ai_call_id AS explanation_ai_call_id
       FROM scorecards current
       LEFT JOIN scorecard_explanation_versions explanation
         ON explanation.scorecard_id = current.scorecard_id
        AND NOT EXISTS (
          SELECT 1 FROM scorecard_explanation_versions newer
          WHERE newer.scorecard_id = explanation.scorecard_id
            AND (newer.created_at > explanation.created_at
              OR (newer.created_at = explanation.created_at
                AND newer.explanation_id > explanation.explanation_id))
        )
       WHERE current.dataset_id = ?
         AND NOT EXISTS (
           SELECT 1 FROM scorecards newer
           WHERE newer.dataset_id = current.dataset_id
             AND newer.ticker = current.ticker
             AND (newer.computed_at > current.computed_at
               OR (newer.computed_at = current.computed_at
                 AND newer.scorecard_id > current.scorecard_id))
         )
       ORDER BY current.ticker`,
    )
    .all(datasetId) as Array<{
    result_json: string;
    explanation_text: string | null;
    explanation_source: "ai" | "template" | null;
    explanation_model: string | null;
    explanation_prompt_version: string | null;
    explanation_cited_fact_ids_json: string | null;
    explanation_numbers_verified: number | null;
    explanation_created_at: string | null;
    explanation_ai_unavailable_reason: string | null;
    explanation_fix_hint: string | null;
    explanation_ai_call_id: string | null;
  }>;

  return rows.map((row) => {
    const scorecard = JSON.parse(row.result_json) as StoredScorecard;
    const explanation =
      row.explanation_text === null ||
      row.explanation_source === null ||
      row.explanation_cited_fact_ids_json === null ||
      row.explanation_created_at === null ||
      row.explanation_numbers_verified === null
        ? null
        : {
            scorecardId: scorecard.scorecardId,
            text: row.explanation_text,
            source: row.explanation_source,
            model: row.explanation_model,
            promptVersion: row.explanation_prompt_version,
            citedFactIds: JSON.parse(row.explanation_cited_fact_ids_json) as string[],
            numbersVerified: row.explanation_numbers_verified === 1,
            generatedAt: row.explanation_created_at,
            aiUnavailableReason: row.explanation_ai_unavailable_reason,
            fixHint: row.explanation_fix_hint,
            auditId: row.explanation_ai_call_id,
          };
    return { ...scorecard, explanation };
  });
}

export function scorecardExplanation(
  database: KeelDatabase,
  scorecardId: string,
): StoredScorecardExplanation | null {
  const row = database.db
    .prepare(
      `SELECT text, source, model, prompt_version, cited_fact_ids_json,
              numbers_verified, created_at, ai_unavailable_reason, fix_hint, ai_call_id
       FROM scorecard_explanation_versions
       WHERE scorecard_id = ?
       ORDER BY created_at DESC, explanation_id DESC
       LIMIT 1`,
    )
    .get(scorecardId) as
    | {
        text: string;
        source: "ai" | "template";
        model: string | null;
        prompt_version: string | null;
        cited_fact_ids_json: string;
        numbers_verified: number;
        created_at: string;
        ai_unavailable_reason: string | null;
        fix_hint: string | null;
        ai_call_id: string | null;
      }
    | undefined;
  if (!row) return null;
  return {
    scorecardId,
    text: row.text,
    source: row.source,
    model: row.model,
    promptVersion: row.prompt_version,
    citedFactIds: JSON.parse(row.cited_fact_ids_json) as string[],
    numbersVerified: row.numbers_verified === 1,
    generatedAt: row.created_at,
    aiUnavailableReason: row.ai_unavailable_reason,
    fixHint: row.fix_hint,
    auditId: row.ai_call_id,
  };
}

export function storeScorecardExplanation(
  database: KeelDatabase,
  explanation: ScorecardExplanationInput,
): StoredScorecardExplanation {
  database.db
    .prepare(
      `INSERT INTO scorecard_explanation_versions(
        explanation_id, scorecard_id, text, source, model, prompt_version, cited_fact_ids_json,
        numbers_verified, ai_call_id, ai_unavailable_reason, fix_hint, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      `exp_${randomUUID()}`,
      explanation.scorecardId,
      explanation.text,
      explanation.source,
      explanation.model,
      explanation.promptVersion,
      JSON.stringify(explanation.citedFactIds),
      explanation.numbersVerified ? 1 : 0,
      explanation.auditId,
      explanation.aiUnavailableReason,
      explanation.fixHint,
      explanation.generatedAt,
    );
  return scorecardExplanation(database, explanation.scorecardId) ?? explanation;
}
