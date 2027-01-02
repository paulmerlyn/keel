import { readFile } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import type { ScorecardResult, ScorecardTestId } from "./scorecard";
import {
  SCORECARD_TEST_LABELS,
  scorecardInputLabel,
  templateScorecardSummary,
} from "./scorecard-language";

export {
  scorecardInputLabel,
  scorecardTestLabel,
  templateScorecardSummary,
} from "./scorecard-language";

export const AI10_PROMPT_VERSION = "ai10/v1";
const OLLAMA_BASE_URL = "http://localhost:11434";
const TEST_IDS = new Set<string>(Object.keys(SCORECARD_TEST_LABELS));

function isScorecardTestId(value: string): value is ScorecardTestId {
  return TEST_IDS.has(value);
}

export interface ScorecardExplanationFact {
  factId: string;
  label: string;
  value: number;
  unit: "score" | "ratio" | "pct" | "usd" | "count" | "years";
  period: string | null;
}

interface TextFact {
  factId: string;
  label: string;
  value: string;
}

interface Ai10Output {
  text: string;
  citedFactIds: string[];
  numbersUsed: Array<{
    factId: string;
    value: number;
    unit: ScorecardExplanationFact["unit"];
  }>;
}

export interface Ai10Attempt {
  status: "ok" | "invalid" | "unavailable";
  rawOutput: string | null;
  output: Ai10Output | null;
  schemaValid: boolean;
  evidenceCheck: "passed" | "failed" | "not_applicable";
  numberCheck: "passed" | "failed" | "not_applicable";
  validationAttempt: number;
  queueWaitMs: number;
  outputLength: number;
  latencyMs: number;
  errorCode: string | null;
  errorMessage: string | null;
  fixHint: string | null;
}

export interface ScorecardExplanationDraft {
  text: string;
  source: "ai" | "template";
  model: string | null;
  promptVersion: string | null;
  citedFactIds: string[];
  numbersVerified: boolean;
  aiUnavailableReason: string | null;
  fixHint: string | null;
  attempts: Ai10Attempt[];
}

const ai10OutputSchema = z
  .object({
    text: z.string().min(1).max(2000),
    citedFactIds: z.array(z.string()).min(1).max(30),
    numbersUsed: z.array(
      z
        .object({
          factId: z.string(),
          value: z.number().finite(),
          unit: z.enum(["score", "ratio", "pct", "usd", "count", "years"]),
        })
        .strict(),
    ),
  })
  .strict();

function trimPeriod(value: string): string {
  return value.replace(/[.!?]+$/, "");
}

function visibleGap(code: string, testId: string, reason: string): string {
  switch (code) {
    case "fundamentals_unavailable":
      return "No SEC filing record is available for this ticker";
    case "foreign_filer_partial_evidence":
      return "This is a foreign filer, so the available filing evidence is partial";
    case "price_history_unavailable":
      return "Historical share prices are not stored, so past valuations cannot be compared";
    case "invalid_denominator":
      return "The available values do not support a meaningful comparison";
    case "minimum_scored_tests_not_met":
      return "There is not enough scored evidence to calculate an overall score";
    case "required_concept_unavailable": {
      const label = isScorecardTestId(testId) ? SCORECARD_TEST_LABELS[testId] : "This test";
      return `${label} needs filing facts that are not available`;
    }
    default:
      return trimPeriod(reason);
  }
}

function normalizeInputValue(value: number, unit: string): {
  value: number;
  unit: ScorecardExplanationFact["unit"];
} {
  if (unit === "usd_cents") return { value: value / 100, unit: "usd" };
  if (unit === "usd_per_share") return { value, unit: "usd" };
  if (unit === "pct") return { value, unit: "pct" };
  if (unit === "years") return { value, unit: "years" };
  if (unit === "count") return { value, unit: "count" };
  return { value, unit: "ratio" };
}

function buildExplanationInput(scorecard: ScorecardResult): {
  payload: Record<string, unknown>;
  numericFacts: ScorecardExplanationFact[];
  textFacts: TextFact[];
} {
  const numericFacts: ScorecardExplanationFact[] = [];
  const textFacts: TextFact[] = [];
  const addNumeric = (
    factId: string,
    label: string,
    value: number,
    unit: ScorecardExplanationFact["unit"],
    period: string | null = null,
  ) => numericFacts.push({ factId, label, value, unit, period });

  if (scorecard.score !== null) {
    addNumeric("overall:score", "Overall durability score", scorecard.score, "score");
  }
  addNumeric(
    "overall:scored-test-count",
    "Number of scored tests",
    scorecard.confidenceInputs.scoredTestCount,
    "count",
  );
  addNumeric(
    "overall:total-test-count",
    "Number of tests",
    scorecard.confidenceInputs.totalTestCount,
    "count",
  );
  addNumeric("overall:confidence", "Evidence completeness", scorecard.confidence * 100, "pct");

  const testPayload = scorecard.tests.map((test) => {
    const label = SCORECARD_TEST_LABELS[test.id];
    if (test.score !== null) {
      addNumeric(`test:${test.id}:score`, `${label} score`, test.score, "score");
    }
    const inputs = test.inputs.map((input, index) => {
      const factId = `test:${test.id}:input:${input.name}:${index}`;
      let value: number | string | null = input.value;
      if (typeof input.value === "number") {
        const normalized = normalizeInputValue(input.value, input.unit);
        addNumeric(factId, scorecardInputLabel(input.name), normalized.value, normalized.unit, input.period);
        value = normalized.value;
      }
      return {
        factId,
        label: scorecardInputLabel(input.name),
        value,
        unit: input.unit === "usd_cents" ? "USD" : input.unit,
        period: input.period,
      };
    });
    for (const [index, threshold] of test.thresholds.entries()) {
      const normalized = normalizeInputValue(threshold.value, threshold.unit);
      addNumeric(
        `test:${test.id}:threshold:${threshold.name}:${index}`,
        scorecardInputLabel(threshold.name),
        normalized.value,
        normalized.unit,
      );
    }
    for (const subscore of test.subscores) {
      addNumeric(
        `test:${test.id}:subscore:${subscore.name}`,
        `${label} ${scorecardInputLabel(subscore.name)}`,
        subscore.score,
        "score",
      );
    }
    return {
      factId: `test:${test.id}:status`,
      label,
      status: test.status,
      score: test.score,
      trafficLight: test.trafficLight,
      reason: trimPeriod(test.reason),
      inputs,
    };
  });
  for (const test of testPayload) {
    textFacts.push({
      factId: test.factId,
      label: test.label,
      value: `${test.status}: ${test.reason}`,
    });
  }

  for (const [index, threshold] of scorecard.overallThresholds.entries()) {
    const normalized = normalizeInputValue(threshold.value, threshold.unit);
    addNumeric(
      `overall:threshold:${threshold.name}:${index}`,
      scorecardInputLabel(threshold.name),
      normalized.value,
      normalized.unit,
    );
  }

  const gaps = scorecard.dataGaps.map((gap, index) => {
    const factId = `gap:${gap.testId}:${index}`;
    const value = visibleGap(gap.code, gap.testId, gap.reason);
    textFacts.push({ factId, label: "Data gap", value });
    return { factId, label: "Data gap", value };
  });

  return {
    payload: {
      status: scorecard.status,
      trafficLight: scorecard.trafficLight,
      tests: testPayload,
      dataGaps: gaps,
      facts: numericFacts,
    },
    numericFacts,
    textFacts,
  };
}

function sentenceCount(text: string): number {
  return (text.match(/[.!?](?=\s|$)/g) ?? []).length;
}

function numberCheck(text: string, facts: ScorecardExplanationFact[]): boolean {
  const periods = facts.flatMap((fact) => {
    if (!fact.period) return [];
    return fact.period.match(/\b(?:19|20)\d{2}\b/g) ?? [];
  });
  const remainder = text.replace(/\b\d{4}-\d{2}-\d{2}\b/g, (date) =>
    periods.some((year) => date.startsWith(year)) ? " " : date,
  );
  const years = new Set(periods);
  for (const match of remainder.matchAll(/[$€£]?\s*-?\d[\d,]*(?:\.\d+)?%?/g)) {
    const raw = match[0].trim();
    const numeric = Number(raw.replace(/[$€£,%\s]/g, ""));
    if (!Number.isFinite(numeric)) return false;
    const isPercent = raw.endsWith("%");
    const decimalPlaces = raw.includes(".") ? raw.split(".").at(-1)!.replace(/%$/, "").length : 0;
    const allowed = facts.filter((fact) => !isPercent || fact.unit === "pct");
    const matchesFact = allowed.some((fact) => {
      const scaledValues =
        fact.unit === "usd"
          ? [fact.value, fact.value / 1_000, fact.value / 1_000_000, fact.value / 1_000_000_000]
          : [fact.value];
      const tolerance = Math.max(0.005, 0.5 * 10 ** -decimalPlaces, Math.abs(fact.value) * 0.001);
      return scaledValues.some((candidate) => Math.abs(numeric - candidate) <= tolerance);
    });
    if (matchesFact) continue;
    if (
      !isPercent &&
      /^\d{4}$/.test(raw) &&
      years.has(raw) &&
      !/^\s*(?:thousand|million|billion|trillion|k\b|m\b|bn\b|mm\b|usd|dollars?|shares?)/i.test(
        remainder.slice((match.index ?? 0) + match[0].length),
      )
    ) {
      continue;
    }
    return false;
  }
  return true;
}

function outputChecks(
  output: Ai10Output,
  numericFacts: ScorecardExplanationFact[],
  textFacts: TextFact[],
): { evidence: boolean; numbers: boolean; prose: boolean } {
  const knownIds = new Set([
    ...numericFacts.map((fact) => fact.factId),
    ...textFacts.map((fact) => fact.factId),
  ]);
  const cited = new Set(output.citedFactIds);
  const evidence =
    output.citedFactIds.length > 0 &&
    output.citedFactIds.every((factId) => knownIds.has(factId)) &&
    output.numbersUsed.every((item) => cited.has(item.factId));
  let numbers = numberCheck(output.text, numericFacts);
  for (const used of output.numbersUsed) {
    const fact = numericFacts.find((item) => item.factId === used.factId);
    if (!fact || fact.unit !== used.unit || Math.abs(fact.value - used.value) > 0.0001) {
      numbers = false;
    }
  }
  const prose =
    sentenceCount(output.text) >= 2 &&
    sentenceCount(output.text) <= 3 &&
    !/\b(?:buy|sell|hold|purchase|add|trim|reduce|rebalance|trade|recommend(?:ation)?)\b/i.test(
      output.text,
    );
  return { evidence, numbers, prose };
}

function templateDraft(
  scorecard: ScorecardResult,
  reason: string | null,
  fixHint: string | null,
  attempts: Ai10Attempt[],
): ScorecardExplanationDraft {
  const scoredTests = scorecard.tests.filter(
    (test) => test.score !== null && test.status === "scored",
  );
  return {
    text: templateScorecardSummary(scorecard),
    source: "template",
    model: null,
    promptVersion: null,
    citedFactIds: scoredTests.map((test) => `test:${test.id}:score`),
    numbersVerified: true,
    aiUnavailableReason: reason,
    fixHint,
    attempts,
  };
}

async function loadSystemPrompt(root: string, promptVersion: string): Promise<string> {
  const versionMatch = /^ai10\/(v[1-9]\d*)$/.exec(promptVersion);
  if (!versionMatch) throw new Error("The configured AI-10 prompt version is invalid.");
  const filename = path.join(root, "prompts", "ai10-explain-scorecard", `${versionMatch[1]}.md`);
  const contents = await readFile(filename, "utf8");
  const systemMatch = contents.match(
    /## System instructions to send to the model\s+```text\s*([\s\S]*?)```/,
  );
  const outputMatch = contents.match(/## Required output[\s\S]*?```json\s*([\s\S]*?)```/);
  if (!systemMatch?.[1] || !outputMatch?.[1]) {
    throw new Error("The configured AI-10 prompt is missing its instructions or output schema.");
  }
  return `${systemMatch[1].trim()}\n\nRequired output example:\n${outputMatch[1].trim()}`;
}

export async function explainScorecard(
  scorecard: ScorecardResult,
  options: {
    model: string;
    promptVersion: string;
    temperature: number;
    contextTokens: number;
    maxOutputTokens: number;
    keepAliveSeconds: number;
    queueWaitMs?: number;
    signal?: AbortSignal;
    root?: string;
    fetchImpl?: typeof fetch;
  },
): Promise<ScorecardExplanationDraft> {
  const template = templateDraft(scorecard, null, null, []);
  if (scorecard.status !== "scored") return template;

  let systemPrompt: string;
  try {
    systemPrompt = await loadSystemPrompt(options.root ?? process.cwd(), options.promptVersion);
  } catch {
    return templateDraft(
      scorecard,
      "The scorecard explanation prompt is unavailable.",
      "Check the configured AI-10 prompt version and prompt file.",
      [],
    );
  }

  const { payload, numericFacts, textFacts } = buildExplanationInput(scorecard);
  const attempts: Ai10Attempt[] = [];
  const fetchImpl = options.fetchImpl ?? fetch;
  const queueWaitMs = Math.max(0, Math.round(options.queueWaitMs ?? 0));
  let retryReason: string | null = null;
  for (let index = 0; index < 2; index += 1) {
    const startedAt = Date.now();
    let requestLatencyMs: number | null = null;
    let response: Response;
    try {
      response = await fetchImpl(`${OLLAMA_BASE_URL}/api/chat`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        signal: AbortSignal.any(
          [options.signal, AbortSignal.timeout(60_000)].filter(
            (signal): signal is AbortSignal => signal !== undefined,
          ),
        ),
        body: JSON.stringify({
          model: options.model,
          messages: [
            { role: "system", content: systemPrompt },
            { role: "user", content: JSON.stringify(payload) },
            ...(retryReason
              ? [{ role: "user" as const, content: `The previous draft failed validation: ${retryReason}. Write a fresh explanation from the supplied facts.` }]
              : []),
          ],
          format: z.toJSONSchema(ai10OutputSchema) as Record<string, unknown>,
          stream: false,
          think: false,
          keep_alive: options.keepAliveSeconds,
          options: {
            temperature: options.temperature,
            num_ctx: options.contextTokens,
            num_predict: options.maxOutputTokens,
            seed: 42,
          },
        }),
      });
    } catch (error) {
      if (options.signal?.aborted) throw error;
      const errorName =
        typeof error === "object" && error !== null && "name" in error
          ? String(error.name)
          : "";
      const cause =
        typeof error === "object" && error !== null && "cause" in error
          ? error.cause
          : null;
      const causeCode =
        typeof cause === "object" && cause !== null && "code" in cause
          ? String(cause.code)
          : "";
      const timedOut = errorName === "TimeoutError" || errorName === "AbortError";
      const connectionRefused = causeCode === "ECONNREFUSED";
      const errorMessage = timedOut
        ? "The Ollama request timed out; Ollama may still be running but not responding in time."
        : connectionRefused
          ? "Keel could not connect to Ollama; the local service refused the connection."
          : "Keel could not complete the request to the local Ollama service.";
      const fixHint = timedOut
        ? `Check whether Ollama is responsive and the configured model "${options.model}" has finished loading.`
        : connectionRefused
          ? "Start Ollama and confirm the configured fast model is installed."
          : `Check the local Ollama service and the configured model "${options.model}".`;
      attempts.push({
        status: "unavailable",
        rawOutput: null,
        output: null,
        schemaValid: false,
        evidenceCheck: "not_applicable",
        numberCheck: "not_applicable",
        validationAttempt: index + 1,
        queueWaitMs,
        outputLength: 0,
        latencyMs: requestLatencyMs ?? Date.now() - startedAt,
        errorCode: timedOut
          ? "AI_TIMEOUT"
          : connectionRefused
            ? "AI_CONNECTION_REFUSED"
            : "AI_NETWORK_ERROR",
        errorMessage,
        fixHint,
      });
      return templateDraft(scorecard, errorMessage, fixHint, attempts);
    }
    if (!response.ok) {
      const errorBody = await response.text();
      requestLatencyMs = Date.now() - startedAt;
      const reason = `Ollama returned HTTP ${response.status} for model "${options.model}": ${errorBody.slice(0, 500)}`;
      const modelMissing =
        response.status === 404 &&
        /model.{0,120}(not found|does not exist)|(not found|does not exist).{0,120}model/i.test(
          errorBody,
        );
      const errorCode = modelMissing ? "AI_MODEL_NOT_INSTALLED" : "AI_HTTP_ERROR";
      const errorMessage = modelMissing
        ? `The configured model "${options.model}" is not installed. ${reason}`
        : `Ollama returned HTTP ${response.status} for the configured model "${options.model}": ${errorBody.slice(0, 500)}`;
      const hint = modelMissing
        ? `Run "ollama pull ${options.model}" and retry.`
        : `Check Ollama's HTTP ${response.status} response and retry when the local service is ready.`;
      attempts.push({
        status: "unavailable",
        rawOutput: null,
        output: null,
        schemaValid: false,
        evidenceCheck: "failed",
        numberCheck: "not_applicable",
        validationAttempt: index + 1,
        queueWaitMs,
        outputLength: 0,
        latencyMs: requestLatencyMs,
        errorCode,
        errorMessage,
        fixHint: hint,
      });
      return templateDraft(scorecard, errorMessage, hint, attempts);
    }

    let rawOutput: string;
    try {
      const body = (await response.json()) as { message?: { content?: string } };
      rawOutput = body.message?.content ?? "";
    } catch {
      rawOutput = "";
    }
    requestLatencyMs = Date.now() - startedAt;
    let output: Ai10Output | null = null;
    let schemaValid = false;
    let evidenceValid = false;
    let numbersValid = false;
    let proseValid = false;
    try {
      const parsed = ai10OutputSchema.safeParse(JSON.parse(rawOutput));
      schemaValid = parsed.success;
      if (parsed.success) {
        output = parsed.data;
        const checks = outputChecks(output, numericFacts, textFacts);
        evidenceValid = checks.evidence;
        numbersValid = checks.numbers;
        proseValid = checks.prose;
      }
    } catch {
      schemaValid = false;
    }

    if (schemaValid && output && evidenceValid && numbersValid && proseValid) {
      attempts.push({
        status: "ok",
        rawOutput,
        output,
        schemaValid: true,
        evidenceCheck: "passed",
        numberCheck: "passed",
        validationAttempt: index + 1,
        queueWaitMs,
        outputLength: rawOutput.length,
        latencyMs: requestLatencyMs,
        errorCode: null,
        errorMessage: null,
        fixHint: null,
      });
      return {
        text: output.text,
        source: "ai",
        model: options.model,
        promptVersion: options.promptVersion,
        citedFactIds: [...new Set(output.citedFactIds)],
        numbersVerified: true,
        aiUnavailableReason: null,
        fixHint: null,
        attempts,
      };
    }

    retryReason = !schemaValid
      ? "the response did not match the required JSON shape"
      : !evidenceValid
        ? "the response cited a fact that was not supplied"
        : !numbersValid
          ? "the response included a number that did not match a supplied fact"
          : "the response did not meet the sentence or recommendation rules";
    attempts.push({
      status: "invalid",
      rawOutput,
      output,
      schemaValid,
      evidenceCheck: evidenceValid ? "passed" : "failed",
      numberCheck:
        schemaValid && output
          ? numbersValid
            ? "passed"
            : "failed"
          : "not_applicable",
      validationAttempt: index + 1,
      queueWaitMs,
      outputLength: rawOutput.length,
      latencyMs: requestLatencyMs,
      errorCode: "AI_OUTPUT_INVALID",
      errorMessage: retryReason,
      fixHint: "The deterministic summary is shown instead.",
    });
  }

  return templateDraft(
    scorecard,
    "The model output did not pass scorecard explanation checks.",
    "The deterministic summary is shown instead.",
    attempts,
  );
}
