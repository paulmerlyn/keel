import { createHash, randomUUID } from "node:crypto";
import { z } from "zod";
import { getEnvironment } from "@/config/environment";
import {
  ConfigValidationError,
  loadSeedConfig,
  resolveProfileConfig,
} from "@/config/loader";
import { openKeelDatabase } from "@/db/database";
import {
  explainScorecard,
  AI10_PROMPT_VERSION,
  type ScorecardExplanationDraft,
} from "@/domain/fundamentals/scorecard-explanation";
import {
  latestScorecard,
  scorecardMatchesProvenance,
  scorecardExplanation,
  storeScorecardExplanation,
} from "@/domain/fundamentals/scorecard-store";
import { explanationMatchesModelAndPrompt } from "@/domain/fundamentals/scorecard-explanation-version";
import { isSafeDeployment } from "@/guardrails/deployment";

export const dynamic = "force-dynamic";

const tickerSchema = z.string().trim().toUpperCase().regex(/^[A-Z0-9][A-Z0-9._-]{0,23}$/);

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

function queueWaitMs(request: Request): number {
  const value = Number(request.headers.get("x-keel-queue-wait-ms"));
  return Number.isFinite(value) && value >= 0
    ? Math.min(300_000, Math.round(value))
    : 0;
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
      "SCORECARD_REFUSED",
      "Scorecard explanations are refused because this deployment configuration is unsafe.",
    );
  }

  const params = await context.params;
  const parsedTicker = tickerSchema.safeParse(params.ticker);
  if (!parsedTicker.success) {
    return errorResponse(400, "BAD_REQUEST", "A valid ticker is required.");
  }

  const seed = await loadSeedConfig(process.cwd());
  const database = await openKeelDatabase({ dataSource: environment.KEEL_DATA_SOURCE });
  try {
    const datasetId = datasetIdFor(environment);
    const dataset = database.db
      .prepare("SELECT source, dataset_version FROM datasets WHERE dataset_id = ?")
      .get(datasetId) as { source: "real" | "demo"; dataset_version: string } | undefined;
    if (!dataset) {
      return errorResponse(404, "NOT_FOUND", "No active dataset is available for scorecard explanation.");
    }
    if (dataset.source !== environment.KEEL_DATA_SOURCE) {
      return errorResponse(403, "DATA_PROVENANCE", "The active dataset does not match the configured data source.");
    }

    const scorecard = latestScorecard(database, datasetId, parsedTicker.data);
    if (!scorecard) {
      return errorResponse(404, "NOT_FOUND", "No scorecard exists for this ticker.");
    }
    if (!scorecardMatchesProvenance(scorecard, {
      source: dataset.source,
      datasetId,
      datasetVersion: dataset.dataset_version,
    })) {
      return errorResponse(403, "DATA_PROVENANCE", "The scorecard does not match the active dataset provenance.");
    }

    const activeProfile = database.getActiveProfile();
    let policy = seed;
    if (activeProfile) {
      try {
        policy = resolveProfileConfig(seed, activeProfile.params);
      } catch (error) {
        if (!(error instanceof ConfigValidationError)) throw error;
        return errorResponse(503, "CONFIG_VALIDATION", "The active policy profile is invalid.", {
          issues: error.issues,
        });
      }
    }

    const promptVersion = policy.ai.promptVersions.ai10 ?? AI10_PROMPT_VERSION;
    const configuredFastModel = seed.ai.model.fast;
    const existing = scorecardExplanation(database, scorecard.scorecardId);
    const forceRegenerate = request.headers.get("x-keel-regenerate") === "true";
    if (
      !forceRegenerate &&
      explanationMatchesModelAndPrompt(existing, configuredFastModel, promptVersion)
    ) {
      return Response.json(existing);
    }
    const inputHash = createHash("sha256")
      .update(JSON.stringify({
        scorecardId: scorecard.scorecardId,
        tests: scorecard.tests,
        dataGaps: scorecard.dataGaps.map(({ code, testId, reason }) => ({ code, testId, reason })),
      }))
      .digest("hex");
    let draft: ScorecardExplanationDraft;
    try {
      draft = await explainScorecard(scorecard, {
        model: configuredFastModel,
        promptVersion,
        temperature: policy.ai.temperature.explanation,
        contextTokens: policy.ai.contextTokens.default,
        maxOutputTokens: policy.ai.scorecardExplanationMaxOutputTokens,
        keepAliveSeconds: policy.ai.scorecardExplanationKeepAliveSeconds,
        queueWaitMs: queueWaitMs(request),
        signal: request.signal,
      });
    } catch (error) {
      if (request.signal.aborted) {
        return errorResponse(499, "REQUEST_CANCELLED", "The scorecard explanation request was cancelled.");
      }
      throw error;
    }

    let auditId: string | null = null;
    for (const attempt of draft.attempts) {
      const aiCallId = `aic_${randomUUID()}`;
      database.db
        .prepare(
          `INSERT INTO ai_calls(
            ai_call_id, ai_point, dataset_id, provider, model, prompt_version, schema_version,
            temperature, context_tokens, input_hash, input_json_local, output_json, raw_output_local,
            schema_valid, evidence_check, number_check, confidence, latency_ms, prompt_tokens,
            completion_tokens, status, error_code, error_message, fix_hint, created_at,
            queue_wait_ms, validation_attempt, output_length
          ) VALUES (?, 'ai10', ?, 'ollama', ?, ?, 'ai10-v1', ?, ?, ?, NULL, NULL, NULL, ?, ?, ?, NULL,
            ?, NULL, NULL, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          aiCallId,
          datasetId,
          configuredFastModel,
          promptVersion,
          policy.ai.temperature.explanation,
          policy.ai.contextTokens.default,
          inputHash,
          attempt.schemaValid ? 1 : 0,
          attempt.evidenceCheck,
          attempt.numberCheck,
          attempt.latencyMs,
          attempt.status,
          attempt.errorCode,
          attempt.errorMessage,
          attempt.fixHint,
          new Date().toISOString(),
          attempt.queueWaitMs,
          attempt.validationAttempt,
          attempt.outputLength,
        );
      if (attempt.status === "ok") auditId = aiCallId;
    }

    if (existing && draft.source !== "ai") {
      return errorResponse(
        503,
        "AI_EXPLANATION_UNAVAILABLE",
        draft.aiUnavailableReason ?? "A new AI explanation could not be validated; the saved explanation was kept.",
        { fixHint: draft.fixHint },
      );
    }

    return Response.json(
      storeScorecardExplanation(database, {
        scorecardId: scorecard.scorecardId,
        text: draft.text,
        source: draft.source,
        model: draft.model,
        promptVersion: draft.promptVersion,
        citedFactIds: draft.citedFactIds,
        numbersVerified: draft.numbersVerified,
        generatedAt: new Date().toISOString(),
        aiUnavailableReason: draft.aiUnavailableReason,
        fixHint: draft.fixHint,
        auditId,
      }),
    );
  } finally {
    database.close();
  }
}
