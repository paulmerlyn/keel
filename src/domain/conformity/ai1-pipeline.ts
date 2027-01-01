import { randomUUID } from "node:crypto";
import type { KeelDatabase } from "@/db/database";
import type { KeelConfig } from "@/config/loader";
import { classifyTicker, currentOverrides, resolveInstrumentType } from "./classification";
import { buildAi1Input, classifyWithAi1, type Ai1Result } from "./ai1";
import { computeFacts, hasDataGap, latestPrice, type ComputedFact } from "@/domain/fundamentals/facts";
import { fundamentalsAreStale, readCachedFundamentals } from "@/domain/fundamentals/sec";
import type { BucketId } from "./engine";

/**
 * AI-1 pipeline placement.
 *
 * Order of authority: override, deterministic rule, registry hint, AI-1, then
 * the review queue. AI-1 runs only for holdings that reach its stage, and only
 * when computed facts exist. Deterministic review forcing applies regardless of
 * model confidence: data gaps, stale fundamentals or price, a P/E within the
 * configured margin of the ceiling, negative or distorted earnings, a foreign
 * filer, or confidence below the auto-accept threshold.
 */

export type ReviewReason =
  | "low_confidence"
  | "invalid_ai_output"
  | "ai_unavailable"
  | "ambiguous_instrument"
  | "rule_conflict"
  | "data_gap"
  | "stale_data"
  | "pe_near_ceiling"
  | "negative_earnings"
  | "foreign_filer"
  | "model_requested_review";

export interface Ai1Outcome {
  ticker: string;
  bucket: BucketId;
  method: "ai" | "unclassified";
  confidence: number | null;
  suggestion: BucketId | null;
  reviewReason: ReviewReason | null;
  evidence: Array<{ claim: string; source: string }>;
  counterEvidence: Array<{ claim: string; source: string }>;
  citedFactIds: string[];
  facts: ComputedFact[];
  model: string | null;
  promptVersion: string | null;
  aiCallId: string | null;
}

export interface Ai1PipelineOptions {
  datasetId: string;
  policy: KeelConfig;
  root?: string;
  now?: string;
  fetchImpl?: typeof fetch;
  /** Skip the model call entirely; used by tests and by eval mode. */
  skipModel?: boolean;
}

/** Holdings that reach the AI-1 stage: no override, no rule, no hint. */
export function tickersNeedingAi1(
  database: KeelDatabase,
  datasetId: string,
): Array<{ ticker: string; instrumentType: string | null; themes: string[] }> {
  const rows = database.db
    .prepare(
      `SELECT DISTINCT p.ticker AS ticker, i.instrument_type AS instrument_type,
              i.themes_json AS themes_json
       FROM positions p
       JOIN instruments i ON i.ticker = p.ticker
       JOIN imports im ON im.import_id = p.import_id
       WHERE p.dataset_id = ? AND im.status = 'committed'`,
    )
    .all(datasetId) as Array<{
    ticker: string;
    instrument_type: string | null;
    themes_json: string;
  }>;

  const overrides = currentOverrides(database, datasetId);
  const needing: Array<{ ticker: string; instrumentType: string | null; themes: string[] }> = [];

  for (const row of rows) {
    const decision = classifyTicker(
      { ticker: row.ticker, instrumentType: row.instrument_type },
      overrides.get(row.ticker)?.bucket ?? null,
    );
    if (decision.method !== "unclassified") continue;
    let themes: string[] = [];
    try {
      const parsed = JSON.parse(row.themes_json) as unknown;
      if (Array.isArray(parsed)) {
        themes = parsed.filter((item): item is string => typeof item === "string");
      }
    } catch {
      themes = [];
    }
    const resolved = resolveInstrumentType(row.ticker, row.instrument_type);
    needing.push({
      ticker: row.ticker,
      instrumentType: resolved.instrumentType,
      themes,
    });
  }
  return needing;
}

/**
 * Deterministic review forcing. Returns the reason review is forced, or null
 * when the model's answer may be auto-accepted.
 */
export function forcedReviewReason(
  facts: ComputedFact[],
  options: {
    confidence: number;
    autoAcceptConfidence: number;
    fitsPreferenceMaxPe: number;
    peMarginPct: number;
    staleFundamentals: boolean;
    stalePrice: boolean;
    isForeignFiler: boolean;
    modelRequestedReview: boolean;
  },
): ReviewReason | null {
  if (options.isForeignFiler) return "foreign_filer";
  if (hasDataGap(facts)) return "data_gap";
  if (options.staleFundamentals || options.stalePrice) return "stale_data";

  const netIncome = facts.find((fact) => fact.factId === "fact_net_income_ttm");
  if (netIncome && netIncome.value !== null && netIncome.value <= 0) {
    return "negative_earnings";
  }

  const pe = facts.find((fact) => fact.factId === "fact_trailing_pe");
  if (pe && pe.value !== null) {
    const ceiling = options.fitsPreferenceMaxPe;
    const margin = (ceiling * options.peMarginPct) / 100;
    if (pe.value >= ceiling - margin && pe.value <= ceiling + margin) {
      return "pe_near_ceiling";
    }
  }

  if (options.modelRequestedReview) return "model_requested_review";
  if (options.confidence < options.autoAcceptConfidence) return "low_confidence";
  return null;
}

function recordAiCall(
  database: KeelDatabase,
  datasetId: string,
  ticker: string,
  result: Ai1Result,
  inputHash: string,
  now: string,
): string {
  const aiCallId = `aic_${randomUUID()}`;
  database.db
    .prepare(
      `INSERT INTO ai_calls(
        ai_call_id, ai_point, dataset_id, provider, model, prompt_version, schema_version,
        temperature, context_tokens, input_hash, input_json_local, output_json, raw_output_local,
        schema_valid, evidence_check, number_check, confidence, latency_ms, prompt_tokens,
        completion_tokens, status, error_code, error_message, fix_hint, created_at
      ) VALUES (?, 'ai1', ?, 'ollama', ?, ?, 'ai1-v1', 0.2, 32768, ?, NULL, ?, NULL,
        ?, ?, ?, ?, NULL, NULL, NULL, ?, ?, ?, ?, ?)`,
    )
    .run(
      aiCallId,
      datasetId,
      result.model ?? "unknown",
      result.promptVersion ?? "ai1/v3",
      inputHash,
      result.output ? JSON.stringify(result.output) : null,
      result.status === "ok" ? 1 : 0,
      result.factIdsVerified ? "passed" : "failed",
      result.numbersVerified ? "passed" : "not_applicable",
      result.output?.confidence ?? null,
      result.status,
      result.status === "ok" ? null : result.status.toUpperCase(),
      result.reason,
      result.fixHint,
      now,
    );
  return aiCallId;
}

/**
 * Run AI-1 for every holding that reaches its stage, then persist the outcome
 * as a classification row (auto-accepted) or a review-queue item (forced).
 */
export async function runAi1Pipeline(
  database: KeelDatabase,
  options: Ai1PipelineOptions,
): Promise<Ai1Outcome[]> {
  const now = options.now ?? new Date().toISOString();
  const root = options.root ?? process.cwd();
  const { policy } = options;
  const outcomes: Ai1Outcome[] = [];

  const candidates = tickersNeedingAi1(database, options.datasetId);
  for (const candidate of candidates) {
    const record = readCachedFundamentals(database, candidate.ticker);
    const price = latestPrice(database, options.datasetId, candidate.ticker);
    const priceStale =
      price.priceDate !== null &&
      (new Date(now).getTime() - new Date(price.priceDate).getTime()) / 86_400_000 >
        policy.data.stalenessLimitDays.prices;

    if (!record) {
      // No cached fundamentals: a data gap, never a guess.
      outcomes.push({
        ticker: candidate.ticker,
        bucket: "unclassified",
        method: "unclassified",
        confidence: null,
        suggestion: null,
        reviewReason: "data_gap",
        evidence: [
          {
            claim: "No fundamentals are cached for this ticker, so AI-1 was not called.",
            source: "fundamentals_cache",
          },
        ],
        counterEvidence: [],
        citedFactIds: [],
        facts: [],
        model: null,
        promptVersion: null,
        aiCallId: null,
      });
      continue;
    }

    const facts = computeFacts(record, {
      priceUsdCents: price.priceUsdCents,
      priceDate: price.priceDate,
      stale: priceStale,
    });
    const fundamentalsStale = fundamentalsAreStale(
      record,
      policy.data.refreshCadenceDays.fundamentals ?? 7,
      new Date(now),
    );

    if (options.skipModel) {
      outcomes.push({
        ticker: candidate.ticker,
        bucket: "unclassified",
        method: "unclassified",
        confidence: null,
        suggestion: null,
        reviewReason: "data_gap",
        evidence: [{ claim: "AI-1 was skipped for this run.", source: "ai1_pipeline" }],
        counterEvidence: [],
        citedFactIds: [],
        facts,
        model: null,
        promptVersion: null,
        aiCallId: null,
      });
      continue;
    }

    const input = buildAi1Input(
      candidate.ticker,
      candidate.instrumentType ?? "other",
      candidate.themes,
      facts,
      now.slice(0, 10),
    );
    const result = await classifyWithAi1(input, facts, {
      model: policy.ai.model.fast,
      fitsPreferenceMaxPe: policy.classification.fitsPreferenceMaxPe,
      autoAcceptConfidence: policy.classification.autoAcceptConfidence,
      temperature: policy.ai.temperature.classification ?? 0.2,
      contextTokens: policy.ai.contextTokens.default,
      root,
      fetchImpl: options.fetchImpl,
    });

    const inputHash = JSON.stringify(input).slice(0, 64);
    const aiCallId = recordAiCall(
      database,
      options.datasetId,
      candidate.ticker,
      result,
      inputHash,
      now,
    );

    if (result.status !== "ok" || !result.output) {
      outcomes.push({
        ticker: candidate.ticker,
        bucket: "unclassified",
        method: "unclassified",
        confidence: null,
        suggestion: null,
        reviewReason: result.status === "unavailable" ? "ai_unavailable" : "invalid_ai_output",
        evidence: [
          {
            claim: result.reason ?? "AI-1 did not produce usable output.",
            source: "ai1_gateway",
          },
        ],
        counterEvidence: [],
        citedFactIds: [],
        facts,
        model: result.model,
        promptVersion: result.promptVersion,
        aiCallId,
      });
      continue;
    }

    const output = result.output;
    const reason = forcedReviewReason(facts, {
      confidence: output.confidence,
      autoAcceptConfidence: policy.classification.autoAcceptConfidence,
      fitsPreferenceMaxPe: policy.classification.fitsPreferenceMaxPe,
      peMarginPct: policy.classification.peCeilingMarginPct,
      staleFundamentals: fundamentalsStale,
      stalePrice: priceStale,
      isForeignFiler: record.isForeignFiler,
      modelRequestedReview: output.needsReview || output.bucket === "unclassified",
    });

    const evidence = output.evidence.map((item) => ({
      claim: item.claim,
      source: `fact:${item.factIds.join(",")}`,
    }));
    const counterEvidence = output.counterEvidence.map((item) => ({
      claim: item.claim,
      source: `fact:${item.factIds.join(",")}`,
    }));

    outcomes.push({
      ticker: candidate.ticker,
      bucket: reason === null ? output.bucket : "unclassified",
      method: reason === null ? "ai" : "unclassified",
      confidence: output.confidence,
      suggestion: output.bucket,
      reviewReason: reason,
      evidence,
      counterEvidence,
      citedFactIds: result.citedFactIds,
      facts,
      model: result.model,
      promptVersion: result.promptVersion,
      aiCallId,
    });
  }

  return outcomes;
}

/**
 * Persist AI-1 outcomes: auto-accepted results become classification rows with
 * method ai; forced results become review-queue items carrying the suggestion,
 * confidence, cited facts, and the reason review was forced.
 */
export function persistAi1Outcomes(
  database: KeelDatabase,
  datasetId: string,
  outcomes: Ai1Outcome[],
  policy: KeelConfig,
  now: string,
): void {
  for (const outcome of outcomes) {
    if (outcome.method === "ai" && outcome.bucket !== "unclassified") {
      database.db
        .prepare(
          `UPDATE classifications SET effective_to = ?
           WHERE dataset_id = ? AND ticker = ? AND effective_to IS NULL`,
        )
        .run(now, datasetId, outcome.ticker);
      database.db
        .prepare(
          `INSERT INTO classifications(
            classification_id, ticker, dataset_id, bucket_id, method, confidence,
            evidence_json, counter_evidence_json, model, prompt_version, ai_call_id,
            effective_from, effective_to, created_at
          ) VALUES (?, ?, ?, ?, 'ai', ?, ?, ?, ?, ?, ?, ?, NULL, ?)`,
        )
        .run(
          `cls_${randomUUID()}`,
          outcome.ticker,
          datasetId,
          outcome.bucket,
          outcome.confidence,
          JSON.stringify(outcome.evidence),
          JSON.stringify(outcome.counterEvidence),
          outcome.model,
          outcome.promptVersion,
          outcome.aiCallId,
          now,
          now,
        );
      continue;
    }

    const existing = database.db
      .prepare(
        "SELECT review_id FROM classification_review_queue WHERE dataset_id = ? AND ticker = ? AND status = 'open'",
      )
      .get(datasetId, outcome.ticker) as { review_id: string } | undefined;
    if (existing) continue;

    database.db
      .prepare(
        `INSERT INTO classification_review_queue(
          review_id, dataset_id, ticker, status, reason, current_bucket_id,
          ai_suggestion_bucket_id, confidence, auto_accept_threshold,
          evidence_json, counter_evidence_json, ai_call_id, created_at,
          resolved_at, resolved_by_override_id
        ) VALUES (?, ?, ?, 'open', ?, 'unclassified', ?, ?, ?, ?, ?, ?, ?, NULL, NULL)`,
      )
      .run(
        `rev_${randomUUID()}`,
        datasetId,
        outcome.ticker,
        outcome.reviewReason ?? "ambiguous_instrument",
        outcome.suggestion,
        outcome.confidence,
        policy.classification.autoAcceptConfidence,
        JSON.stringify(outcome.evidence),
        JSON.stringify(outcome.counterEvidence),
        outcome.aiCallId,
        now,
      );
  }
}
