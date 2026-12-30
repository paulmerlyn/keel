import { describe, expect, it } from "vitest";
import {
  loadEvaluationCases,
  type Ai1EvaluationCase,
  type Ai2EvaluationCase,
} from "../scripts/evals/datasets";
import { scoreAi1, scoreAi2, type ModelReply } from "../scripts/evals/scoring";

const ai1Reply = (
  evaluationCase: Ai1EvaluationCase,
  overrides: Record<string, unknown> = {},
): ModelReply => ({
  caseId: evaluationCase.caseId,
  latencyMs: 125,
  responseText: JSON.stringify({
    bucket: evaluationCase.label.expectedBucket,
    confidence: 0.82,
    evidence: [
      {
        claim: "Synthetic evidence supports the expected classification.",
        factIds: [evaluationCase.input.facts[0]!.factId],
      },
    ],
    counterEvidence: [],
    needsReview: evaluationCase.label.needsReview,
    rationale: "The supplied synthetic evidence supports this bucket.",
    ...overrides,
  }),
});

const ai2Reply = (
  evaluationCase: Ai2EvaluationCase,
  options: { text?: string; omitRequiredFact?: boolean; latencyMs?: number } = {},
): ModelReply => {
  const factIds = evaluationCase.input.facts.map((fact) => fact.factId);
  const numbersUsed = evaluationCase.input.facts.map((fact) => ({
    factId: fact.factId,
    value: fact.value,
    unit: fact.unit as "score" | "pct" | "pp" | "usd_cents" | "count" | "days" | "ratio",
  }));
  const firstValues = numbersUsed.slice(0, 3);
  return {
    caseId: evaluationCase.caseId,
    latencyMs: options.latencyMs ?? 250,
    responseText: JSON.stringify({
      text:
        options.text ??
        `The synthetic portfolio has a score of ${firstValues[0]!.value}, a speculative tail weight of ${firstValues[1]!.value}%, and a cap of ${firstValues[2]!.value}%.`,
      citedFactIds: options.omitRequiredFact
        ? factIds.filter((factId) => factId !== evaluationCase.label.requiredFactIds[0])
        : factIds,
      numbersUsed: firstValues,
    }),
  };
};

async function ai1Case(caseId: string): Promise<Ai1EvaluationCase> {
  const cases = (await loadEvaluationCases("ai1", "all")) as Ai1EvaluationCase[];
  return cases.find((evaluationCase) => evaluationCase.caseId === caseId)!;
}

async function ai2Case(caseId: string): Promise<Ai2EvaluationCase> {
  const cases = (await loadEvaluationCases("ai2", "all")) as Ai2EvaluationCase[];
  return cases.find((evaluationCase) => evaluationCase.caseId === caseId)!;
}

describe("AI-1 scoring", () => {
  it("scores exact and acceptable agreement, review, evidence, confidence, and latency", async () => {
    const first = await ai1Case("ai1-001");
    const borderline = await ai1Case("ai1-004");
    const report = scoreAi1(
      [first, borderline],
      [ai1Reply(first), ai1Reply(borderline, { bucket: borderline.label.acceptableBuckets[0] })],
    );

    expect(report.metrics.exactExpectedBucketAgreement).toBe(0.5);
    expect(report.metrics.acceptableBucketAgreement).toBe(1);
    expect(report.metrics.reviewFlagCorrectness).toBe(1);
    expect(report.metrics.schemaValidRate).toBe(1);
    expect(report.metrics.evidenceFactIdValidity).toBe(1);
    expect(report.metrics.confidenceVsCorrectness.brierScore).toBeCloseTo(0.0324);
    expect(report.latency).toMatchObject({ totalMs: 250, medianMs: 125, perCaseMs: [125, 125] });
    expect(report.metrics.confusionList).toHaveLength(1);
  });

  it("rejects invalid output schemas and reports invalid evidence identifiers", async () => {
    const evaluationCase = await ai1Case("ai1-001");
    const secondCase = await ai1Case("ai1-002");
    const invalidSchema = ai1Reply(evaluationCase, { confidence: 1.2 });
    const invalidEvidence = ai1Reply(secondCase, {
      evidence: [{ claim: "Unsupported synthetic claim.", factIds: ["unknown_fact"] }],
    });
    const report = scoreAi1([evaluationCase, secondCase], [invalidSchema, invalidEvidence]);

    expect(report.metrics.schemaValidRate).toBe(0.5);
    expect(report.metrics.evidenceFactIdValidity).toBe(0);
    expect(report.cases[0]!.validationErrors.length).toBeGreaterThan(0);
    expect(report.cases[1]!.invalidEvidenceFactIds).toEqual(["unknown_fact"]);
  });
});

describe("AI-2 scoring", () => {
  it("checks schema, citations, numbers, required facts, and latency using stub output", async () => {
    const evaluationCase = await ai2Case("ai2-001");
    const response = ai2Reply(evaluationCase);
    const report = scoreAi2([evaluationCase], [response]);

    expect(report.metrics.schemaValidRate).toBe(1);
    expect(report.metrics.citedFactIdValidity).toBe(1);
    expect(report.metrics.numberTextFidelity).toBe(1);
    expect(report.metrics.requiredFactCoverage).toBe(1);
    expect(report.metrics.noTradeRecommendationRate).toBe(1);
    expect(report.latency).toMatchObject({ totalMs: 250, medianMs: 250 });
  });

  it("detects a missing required citation, an invented number, and trade advice", async () => {
    const evaluationCase = await ai2Case("ai2-001");
    const response = ai2Reply(evaluationCase, {
      text: "Buy now; the expected score is 999.",
      omitRequiredFact: true,
    });
    const report = scoreAi2([evaluationCase], [response]);

    expect(report.metrics.requiredFactCoverage).toBeLessThan(1);
    expect(report.metrics.numberTextFidelity).toBe(0);
    expect(report.metrics.noTradeRecommendationRate).toBe(0);
  });

  it("checks stale-data and violation mention completeness and pp wording", async () => {
    const staleCase = await ai2Case("ai2-008");
    const violationCase = await ai2Case("ai2-016");
    const staleReply = ai2Reply(staleCase, { text: "The data is current and fresh." });
    const violationReply = ai2Reply(violationCase, { text: "A violation exists. Drift was -0.4%." });
    const violationOutput = JSON.parse(violationReply.responseText);
    violationOutput.numbersUsed.push({
      factId: "fits_drift_pp",
      value: -0.4,
      unit: "pp",
    });
    violationReply.responseText = JSON.stringify(violationOutput);
    const report = scoreAi2(
      [staleCase, violationCase],
      [staleReply, violationReply],
    );

    expect(report.cases[0]!.staleDataMentionComplete).toBe(false);
    expect(report.cases[1]!.violationMentionComplete).toBe(true);
    expect(report.cases[1]!.percentagePointLanguageCorrect).toBe(false);
  });

  it("accepts documented dollar display formatting for integer-cent facts", async () => {
    const evaluationCase = await ai2Case("ai2-001");
    evaluationCase.input.facts.push({
      factId: "example_amount_cents",
      label: "synthetic amount",
      value: 1_250_000,
      unit: "usd_cents",
    });
    const response = ai2Reply(evaluationCase);
    const output = JSON.parse(response.responseText);
    output.text += " The synthetic amount is $12,500.00.";
    output.citedFactIds.push("example_amount_cents");
    output.numbersUsed.push({
      factId: "example_amount_cents",
      value: 1_250_000,
      unit: "usd_cents",
    });
    response.responseText = JSON.stringify(output);

    const report = scoreAi2([evaluationCase], [response]);
    expect(report.metrics.numberTextFidelity).toBe(1);
  });
});
