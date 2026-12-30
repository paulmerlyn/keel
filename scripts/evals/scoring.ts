import { z } from "zod";
import type {
  Ai1EvaluationCase,
  Ai2EvaluationCase,
} from "./datasets";

const bucketValues = [
  "fits_preference",
  "quality_expensive",
  "diversifiers",
  "speculative_tail",
  "cash",
  "unclassified",
] as const;

const evidenceSchema = z
  .object({
    claim: z.string().min(1).max(500),
    factIds: z.array(z.string()).min(1),
  })
  .strict();

export const ai1OutputSchema = z
  .object({
    bucket: z.enum(bucketValues),
    confidence: z.number().min(0).max(1),
    evidence: z.array(evidenceSchema).min(1),
    counterEvidence: z.array(evidenceSchema),
    needsReview: z.boolean(),
    rationale: z.string().min(1).max(1000),
  })
  .strict();

export const ai2OutputSchema = z
  .object({
    text: z.string().min(1).max(2000),
    citedFactIds: z.array(z.string()).min(1),
    numbersUsed: z.array(
      z
        .object({
          factId: z.string(),
          value: z.number().finite(),
          unit: z.enum([
            "score",
            "pct",
            "pp",
            "usd_cents",
            "count",
            "days",
            "ratio",
          ]),
        })
        .strict(),
    ),
  })
  .strict();

export interface ModelReply {
  caseId: string;
  responseText: string;
  latencyMs: number;
}

interface CaseReply {
  caseId: string;
  latencyMs: number;
  schemaValid: boolean;
  validationErrors: string[];
  rawOutput: string;
}

export interface Ai1ScoreReport {
  kind: "ai1";
  totalCases: number;
  metrics: {
    exactExpectedBucketAgreement: number;
    acceptableBucketAgreement: number;
    perBucket: Record<
      (typeof bucketValues)[number],
      { truePositive: number; falsePositive: number; falseNegative: number; precision: number; recall: number }
    >;
    confusionList: Array<{ caseId: string; expected: string; predicted: string | null }>;
    reviewFlagCorrectness: number;
    schemaValidRate: number;
    evidenceFactIdValidity: number;
    validEvidenceFactIds: number;
    totalEvidenceFactIds: number;
    confidenceVsCorrectness: {
      brierScore: number | null;
      calibrationBins: Array<{
        range: string;
        count: number;
        averageConfidence: number | null;
        exactAccuracy: number | null;
      }>;
    };
  };
  cases: Array<
    CaseReply & {
      expectedBucket: string;
      acceptableBuckets: string[];
      predictedBucket: string | null;
      exactMatch: boolean;
      acceptableMatch: boolean;
      reviewExpected: boolean;
      reviewMatch: boolean;
      confidence: number | null;
      confidenceCorrect: boolean | null;
      evidenceFactIdsValid: boolean;
      invalidEvidenceFactIds: string[];
    }
  >;
  latency: LatencySummary;
}

export interface Ai2ScoreReport {
  kind: "ai2";
  totalCases: number;
  metrics: {
    schemaValidRate: number;
    citedFactIdValidity: number;
    validCitedFactIds: number;
    totalCitedFactIds: number;
    numberTextFidelity: number;
    casesWithMatchingNumbers: number;
    requiredFactCoverage: number;
    fullyCoveredCases: number;
    violationMentionCompleteness: number;
    staleDataMentionCompleteness: number;
    percentagePointLanguageCorrectness: number;
    noTradeRecommendationRate: number;
  };
  cases: Array<
    CaseReply & {
      citedFactIdsValid: boolean;
      invalidFactIds: string[];
      numbersMatchFacts: boolean;
      unmatchedNumbers: string[];
      requiredFactCoverage: number;
      requiredFactIdsMissing: string[];
      violationMentionComplete: boolean;
      staleDataMentionComplete: boolean;
      percentagePointLanguageCorrect: boolean;
      noTradeRecommendation: boolean;
    }
  >;
  latency: LatencySummary;
}

export interface LatencySummary {
  totalMs: number;
  medianMs: number | null;
  perCaseMs: number[];
}

const confidenceRanges = [
  { label: "0.00-0.49", min: 0, max: 0.5 },
  { label: "0.50-0.59", min: 0.5, max: 0.6 },
  { label: "0.60-0.69", min: 0.6, max: 0.7 },
  { label: "0.70-0.79", min: 0.7, max: 0.8 },
  { label: "0.80-0.89", min: 0.8, max: 0.9 },
  { label: "0.90-1.00", min: 0.9, max: 1.000001 },
];

function rate(numerator: number, denominator: number): number {
  return denominator === 0 ? 1 : numerator / denominator;
}

function parseResponse<T>(
  schema: z.ZodType<T>,
  response: ModelReply | undefined,
): { valid: boolean; output: T | null; errors: string[]; rawOutput: string; latencyMs: number } {
  if (!response) {
    return {
      valid: false,
      output: null,
      errors: ["No model reply was recorded for this case."],
      rawOutput: "",
      latencyMs: 0,
    };
  }

  try {
    const parsed = schema.safeParse(JSON.parse(response.responseText) as unknown);
    if (!parsed.success) {
      return {
        valid: false,
        output: null,
        errors: parsed.error.issues.map(
          (issue) => `${issue.path.join(".") || "output"}: ${issue.message}`,
        ),
        rawOutput: response.responseText,
        latencyMs: response.latencyMs,
      };
    }
    return {
      valid: true,
      output: parsed.data,
      errors: [],
      rawOutput: response.responseText,
      latencyMs: response.latencyMs,
    };
  } catch {
    return {
      valid: false,
      output: null,
      errors: ["Model reply was not valid JSON."],
      rawOutput: response.responseText,
      latencyMs: response.latencyMs,
    };
  }
}

function latencySummary(replies: ModelReply[]): LatencySummary {
  const perCaseMs = replies.map((reply) => reply.latencyMs);
  const sorted = [...perCaseMs].sort((left, right) => left - right);
  const middle = Math.floor(sorted.length / 2);
  const medianMs =
    sorted.length === 0
      ? null
      : sorted.length % 2 === 0
        ? (sorted[middle - 1]! + sorted[middle]!) / 2
        : sorted[middle]!;
  return {
    totalMs: perCaseMs.reduce((sum, value) => sum + value, 0),
    medianMs,
    perCaseMs,
  };
}

export function scoreAi1(
  cases: Ai1EvaluationCase[],
  replies: ModelReply[],
): Ai1ScoreReport {
  const repliesByCase = new Map(replies.map((reply) => [reply.caseId, reply]));
  const scored = cases.map((evaluationCase) => {
    const parsed = parseResponse(ai1OutputSchema, repliesByCase.get(evaluationCase.caseId));
    const output = parsed.output;
    const schemaValid =
      parsed.valid &&
      output !== null &&
      evaluationCase.input.allowedBuckets.includes(output.bucket);
    const predictedBucket = schemaValid ? output!.bucket : null;
    const exactMatch = predictedBucket === evaluationCase.label.expectedBucket;
    const acceptableMatch =
      exactMatch ||
      (predictedBucket !== null &&
        evaluationCase.label.acceptableBuckets.includes(predictedBucket as (typeof bucketValues)[number]));
    const factIds = new Set(evaluationCase.input.facts.map((fact) => fact.factId));
    const referencedFactIds = output
      ? [...output.evidence, ...output.counterEvidence].flatMap((item) => item.factIds)
      : [];
    const invalidEvidenceFactIds = referencedFactIds.filter((factId) => !factIds.has(factId));
    const evidenceFactIdsValid =
      output !== null && referencedFactIds.length > 0 && invalidEvidenceFactIds.length === 0;

    return {
      caseId: evaluationCase.caseId,
      latencyMs: parsed.latencyMs,
      schemaValid,
      validationErrors: schemaValid
        ? []
        : parsed.errors.length > 0
          ? parsed.errors
          : ["Output bucket was not allowed by the case input."],
      rawOutput: parsed.rawOutput,
      expectedBucket: evaluationCase.label.expectedBucket,
      acceptableBuckets: evaluationCase.label.acceptableBuckets,
      predictedBucket,
      exactMatch,
      acceptableMatch,
      reviewExpected: evaluationCase.label.needsReview,
      reviewMatch: output !== null && output.needsReview === evaluationCase.label.needsReview,
      confidence: output?.confidence ?? null,
      confidenceCorrect: output === null ? null : acceptableMatch,
      evidenceFactIdsValid,
      invalidEvidenceFactIds,
    };
  });

  const perBucket = Object.fromEntries(
    bucketValues.map((bucket) => {
      const truePositive = scored.filter(
        (item) => item.expectedBucket === bucket && item.predictedBucket === bucket,
      ).length;
      const falsePositive = scored.filter(
        (item) => item.expectedBucket !== bucket && item.predictedBucket === bucket,
      ).length;
      const falseNegative = scored.filter(
        (item) => item.expectedBucket === bucket && item.predictedBucket !== bucket,
      ).length;
      return [
        bucket,
        {
          truePositive,
          falsePositive,
          falseNegative,
          precision: rate(truePositive, truePositive + falsePositive),
          recall: rate(truePositive, truePositive + falseNegative),
        },
      ];
    }),
  ) as Ai1ScoreReport["metrics"]["perBucket"];

  const evidenceIdTotals = cases.reduce((totals, evaluationCase) => {
    const reply = repliesByCase.get(evaluationCase.caseId);
    if (!reply) return totals;
    const parsed = parseResponse(ai1OutputSchema, reply);
    if (!parsed.output) return totals;
    const factIds = new Set(evaluationCase.input.facts.map((fact) => fact.factId));
    const outputIds = [...parsed.output.evidence, ...parsed.output.counterEvidence].flatMap(
      (item) => item.factIds,
    );
    totals.total += outputIds.length;
    totals.valid += outputIds.filter((factId) => factIds.has(factId)).length;
    return totals;
  }, { valid: 0, total: 0 });

  const confidenceValues = scored.filter(
    (item): item is typeof item & { confidence: number; confidenceCorrect: boolean } =>
      item.confidence !== null && item.confidenceCorrect !== null,
  );
  const calibrationBins = confidenceRanges.map((range) => {
    const values = confidenceValues.filter(
      (item) => item.confidence >= range.min && item.confidence < range.max,
    );
    return {
      range: range.label,
      count: values.length,
      averageConfidence:
        values.length === 0
          ? null
          : values.reduce((sum, item) => sum + item.confidence, 0) / values.length,
      exactAccuracy:
        values.length === 0
          ? null
          : values.filter((item) => item.confidenceCorrect).length / values.length,
    };
  });

  return {
    kind: "ai1",
    totalCases: cases.length,
    metrics: {
      exactExpectedBucketAgreement: rate(scored.filter((item) => item.exactMatch).length, cases.length),
      acceptableBucketAgreement: rate(scored.filter((item) => item.acceptableMatch).length, cases.length),
      perBucket,
      confusionList: scored
        .filter((item) => !item.exactMatch)
        .map((item) => ({
          caseId: item.caseId,
          expected: item.expectedBucket,
          predicted: item.predictedBucket,
        })),
      reviewFlagCorrectness: rate(scored.filter((item) => item.reviewMatch).length, cases.length),
      schemaValidRate: rate(scored.filter((item) => item.schemaValid).length, cases.length),
      evidenceFactIdValidity: rate(evidenceIdTotals.valid, evidenceIdTotals.total),
      validEvidenceFactIds: evidenceIdTotals.valid,
      totalEvidenceFactIds: evidenceIdTotals.total,
      confidenceVsCorrectness: {
        brierScore:
          confidenceValues.length === 0
            ? null
            : confidenceValues.reduce(
                (sum, item) => sum + (item.confidence - (item.confidenceCorrect ? 1 : 0)) ** 2,
                0,
              ) / confidenceValues.length,
        calibrationBins,
      },
    },
    cases: scored,
    latency: latencySummary(replies),
  };
}

function normalizeNumber(value: number): number {
  return Math.round(value * 1_000_000) / 1_000_000;
}

interface TextNumber {
  text: string;
  value: number;
  index: number;
  currencySymbol: string | null;
}

function textNumbers(text: string): TextNumber[] {
  const matches = [...text.matchAll(/[$€£]?\s*-?\d[\d,]*(?:\.\d+)?%?/g)];
  return matches.flatMap((match) => {
    const normalized = match[0].replace(/[$€£,%\s]/g, "");
    const value = Number(normalized);
    return Number.isFinite(value)
      ? [{
          text: match[0].trim(),
          value: normalizeNumber(value),
          index: match.index ?? 0,
          currencySymbol: match[0].match(/[$€£]/)?.[0] ?? null,
        }]
      : [];
  });
}

function mentionsViolation(text: string, evaluationCase: Ai2EvaluationCase): boolean {
  const normalizedText = text.toLowerCase().replace(/[_-]/g, " ");
  const violations = evaluationCase.input.violations;
  if (violations.length === 0) return false;
  return violations.every((violation) => {
    const rule = typeof violation.rule === "string" ? violation.rule.replace(/[_-]/g, " ").toLowerCase() : "";
    const positions = Array.isArray(violation.positions)
      ? violation.positions.filter((value): value is string => typeof value === "string")
      : [];
    return (
      (rule.length > 0 && normalizedText.includes(rule)) ||
      positions.some((position) => normalizedText.includes(position.toLowerCase())) ||
      (violations.length === 1 && /\bviolation\b/i.test(text))
    );
  });
}

function mentionsStaleData(text: string): boolean {
  return /\b(stale|outdated|out of date|freshness|aged data|data age|\d+ days? old)\b/i.test(text);
}

function hasCorrectPercentagePointLanguage(
  text: string,
  numbers: TextNumber[],
  numbersUsed: Array<{ factId: string; value: number; unit: string }>,
): boolean {
  return numbers.every((number) => {
    const ppNumber = numbersUsed.some(
      (item) => item.unit === "pp" && normalizeNumber(item.value) === number.value,
    );
    if (!ppNumber) return true;
    const nearby = text.slice(Math.max(0, number.index - 45), number.index + number.text.length + 55);
    return /percentage points?/i.test(nearby) && !/(?:%|percent)/i.test(nearby);
  });
}

function hasTradeRecommendation(text: string): boolean {
  return /\b(?:buy|sell|trim|add|rebalance|purchase)\b/i.test(text);
}

export function scoreAi2(
  cases: Ai2EvaluationCase[],
  replies: ModelReply[],
): Ai2ScoreReport {
  const repliesByCase = new Map(replies.map((reply) => [reply.caseId, reply]));
  const scored = cases.map((evaluationCase) => {
    const parsed = parseResponse(ai2OutputSchema, repliesByCase.get(evaluationCase.caseId));
    const output = parsed.output;
    const factById = new Map(evaluationCase.input.facts.map((fact) => [fact.factId, fact]));
    const allFactIdsValid = output
      ? [...output.citedFactIds, ...output.numbersUsed.map((number) => number.factId)].every((id) => factById.has(id))
      : false;
    const invalidFactIds = output
      ? [...new Set([...output.citedFactIds, ...output.numbersUsed.map((number) => number.factId)].filter((id) => !factById.has(id)))]
      : [];
    const numberTokens = output ? textNumbers(output.text) : [];
    const numbersUsedValid = Boolean(
      output?.numbersUsed.every((number) => {
        const fact = factById.get(number.factId);
        return fact !== undefined && fact.value === number.value && fact.unit === number.unit;
      }),
    );
    const unmatchedNumbers = output
      ? numberTokens
          .filter(
            (token) =>
              !output.numbersUsed.some(
                (number) => {
                  const fact = factById.get(number.factId);
                  if (
                    !fact ||
                    fact.value !== number.value ||
                    fact.unit !== number.unit
                  ) {
                    return false;
                  }
                  if (token.currencySymbol && number.unit === "usd_cents") {
                    return normalizeNumber(token.value * 100) === number.value;
                  }
                  return normalizeNumber(number.value) === token.value;
                },
              ),
          )
          .map((token) => token.text)
      : [];
    const numbersMatchFacts = output !== null && numbersUsedValid && unmatchedNumbers.length === 0;
    const missingRequiredFacts = output
      ? evaluationCase.label.requiredFactIds.filter((id) => !output.citedFactIds.includes(id))
      : evaluationCase.label.requiredFactIds;
    const requiredFactCoverage =
      evaluationCase.label.requiredFactIds.length === 0
        ? 1
        : (evaluationCase.label.requiredFactIds.length - missingRequiredFacts.length) /
          evaluationCase.label.requiredFactIds.length;
    const violationMentionComplete =
      !evaluationCase.label.mustMentionViolation || mentionsViolation(output?.text ?? "", evaluationCase);
    const staleDataMentionComplete =
      !evaluationCase.label.mustMentionStaleData || mentionsStaleData(output?.text ?? "");
    const percentagePointLanguageCorrect = output
      ? hasCorrectPercentagePointLanguage(output.text, numberTokens, output.numbersUsed)
      : false;
    const noTradeRecommendation = output ? !hasTradeRecommendation(output.text) : false;

    return {
      caseId: evaluationCase.caseId,
      latencyMs: parsed.latencyMs,
      schemaValid: parsed.valid,
      validationErrors: parsed.errors,
      rawOutput: parsed.rawOutput,
      citedFactIdsValid: allFactIdsValid,
      invalidFactIds,
      numbersMatchFacts,
      unmatchedNumbers,
      requiredFactCoverage,
      requiredFactIdsMissing: missingRequiredFacts,
      violationMentionComplete,
      staleDataMentionComplete,
      percentagePointLanguageCorrect,
      noTradeRecommendation,
    };
  });

  const citationTotals = cases.reduce((totals, evaluationCase) => {
    const reply = repliesByCase.get(evaluationCase.caseId);
    if (!reply) return totals;
    const parsed = parseResponse(ai2OutputSchema, reply);
    if (!parsed.output) return totals;
    const validFacts = new Set(evaluationCase.input.facts.map((fact) => fact.factId));
    const ids = [...parsed.output.citedFactIds, ...parsed.output.numbersUsed.map((number) => number.factId)];
    totals.total += ids.length;
    totals.valid += ids.filter((id) => validFacts.has(id)).length;
    return totals;
  }, { valid: 0, total: 0 });

  return {
    kind: "ai2",
    totalCases: cases.length,
    metrics: {
      schemaValidRate: rate(scored.filter((item) => item.schemaValid).length, cases.length),
      citedFactIdValidity: rate(citationTotals.valid, citationTotals.total),
      validCitedFactIds: citationTotals.valid,
      totalCitedFactIds: citationTotals.total,
      numberTextFidelity: rate(scored.filter((item) => item.numbersMatchFacts).length, cases.length),
      casesWithMatchingNumbers: scored.filter((item) => item.numbersMatchFacts).length,
      requiredFactCoverage:
        cases.length === 0
          ? 1
          : scored.reduce((sum, item) => sum + item.requiredFactCoverage, 0) / cases.length,
      fullyCoveredCases: scored.filter((item) => item.requiredFactCoverage === 1).length,
      violationMentionCompleteness: rate(scored.filter((item) => item.violationMentionComplete).length, cases.length),
      staleDataMentionCompleteness: rate(scored.filter((item) => item.staleDataMentionComplete).length, cases.length),
      percentagePointLanguageCorrectness: rate(scored.filter((item) => item.percentagePointLanguageCorrect).length, cases.length),
      noTradeRecommendationRate: rate(scored.filter((item) => item.noTradeRecommendation).length, cases.length),
    },
    cases: scored,
    latency: latencySummary(replies),
  };
}
