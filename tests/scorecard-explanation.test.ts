import { describe, expect, it } from "vitest";
import type { ScorecardResult, ScorecardTestId, ScorecardTestResult } from "@/domain/fundamentals/scorecard";
import {
  explainScorecard,
  templateScorecardSummary,
} from "@/domain/fundamentals/scorecard-explanation";

const TESTS: ScorecardTestId[] = ["debt", "cash", "roic", "stability", "valuation"];

function testResult(id: ScorecardTestId, score: number | null): ScorecardTestResult {
  return {
    id,
    label: id,
    score,
    status: score === null ? "data_gap" : "scored",
    trafficLight: score === null ? null : score >= 70 ? "green" : score >= 45 ? "amber" : "red",
    reason: "Computed from the supplied dummy facts.",
    inputs:
      id === "debt"
        ? [{ name: "netDebtToEbitda", value: 1.2, unit: "ratio", period: "2026-12-31", source: null }]
        : id === "cash"
          ? [{ name: "fcfMargin", value: 14, unit: "pct", period: "2022,2023", source: null }]
          : [],
    thresholds: [],
    subscores: [],
  };
}

function scorecard(scores: Array<number | null> = [80, 40, null, null, null]): ScorecardResult {
  const scoredCount = scores.filter((score) => score !== null).length;
  return {
    ticker: "EXAMPLE",
    status: "scored",
    computedAt: "2027-01-20T00:00:00.000Z",
    profileVersion: 1,
    policyVersion: 1,
    computationVersion: "1",
    score: 60,
    trafficLight: "amber",
    confidence: 0.72,
    confidenceInputs: {
      testCoverage: scoredCount / 5,
      scoredTestCount: scoredCount,
      totalTestCount: 5,
      historyCoverage: 1,
      annualObservationCount: 5,
      historyYearsRequested: 5,
      foreignFiler: false,
      foreignEvidence: 1,
      priceFreshness: 1,
      priceFreshnessBudgetDays: 1,
      fundamentalsFreshness: 1,
      fundamentalsFreshnessBudgetDays: 7,
      weights: {
        testCoverage: 20,
        historyCoverage: 20,
        foreignEvidence: 20,
        priceFreshness: 20,
        fundamentalsFreshness: 20,
      },
    },
    overallThresholds: [],
    provenance: {
      source: "demo",
      datasetId: "demo-portfolio",
      datasetVersion: "1",
      fundamentalsFetchedAt: "2027-01-19T00:00:00.000Z",
      priceDate: "2027-01-19",
      periodsUsed: ["2022", "2026"],
    },
    tests: TESTS.map((id, index) => testResult(id, scores[index] ?? null)),
    dataGaps: [],
  };
}

function ollamaResponse(output: unknown): Response {
  return new Response(JSON.stringify({ message: { content: JSON.stringify(output) } }), {
    status: 200,
    headers: { "content-type": "application/json" },
  });
}

function validOutput(
  text = "Debt load scored 80. Cash generation scored 40.",
): Record<string, unknown> {
  return {
    text,
    citedFactIds: ["test:debt:score", "test:cash:score"],
    numbersUsed: [
      { factId: "test:debt:score", value: 80, unit: "score" },
      { factId: "test:cash:score", value: 40, unit: "score" },
    ],
  };
}

describe("AI-10 scorecard explanations", () => {
  it("uses a deterministic summary that handles ties and fewer than five scored tests", () => {
    expect(templateScorecardSummary(scorecard([80, 40, 40, null, null]))).toBe(
      "Debt load is the strongest area; Cash generation and Return on capital share the lowest scores",
    );
    expect(templateScorecardSummary(scorecard([80, null, null, null, null]))).toBe(
      "Debt load is the only scored area; the other tests need more data",
    );
    expect(templateScorecardSummary(scorecard([70, 70, 70, 70, 70]))).toBe(
      "All scored areas have the same result",
    );
  });

  it("accepts cited supplied numbers and rejects an invented number with one regeneration", async () => {
    const outputs = [
      {
        text: "Debt load scored 99. Cash generation scored 40.",
        citedFactIds: ["test:debt:score", "test:cash:score"],
        numbersUsed: [
          { factId: "test:debt:score", value: 99, unit: "score" },
          { factId: "test:cash:score", value: 40, unit: "score" },
        ],
      },
      validOutput(),
    ];
    let calls = 0;
    const result = await explainScorecard(scorecard(), {
      model: "example-fast-model",
      promptVersion: "ai10/v1",
      temperature: 0.3,
      contextTokens: 4096,
      maxOutputTokens: 256,
      keepAliveSeconds: 300,
      fetchImpl: (async () => ollamaResponse(outputs[calls++]!)) as typeof fetch,
    });

    expect(calls).toBe(2);
    expect(result.source).toBe("ai");
    expect(result.numbersVerified).toBe(true);
    expect(result.citedFactIds).toEqual(["test:debt:score", "test:cash:score"]);
    expect(result.attempts.map((attempt) => attempt.status)).toEqual(["invalid", "ok"]);
    expect(result.attempts.map((attempt) => attempt.validationAttempt)).toEqual([1, 2]);
    expect(result.attempts[1]?.outputLength).toBeGreaterThan(0);
  });

  it("replaces a second invalid draft with the template summary", async () => {
    let calls = 0;
    const result = await explainScorecard(scorecard(), {
      model: "example-fast-model",
      promptVersion: "ai10/v1",
      temperature: 0.3,
      contextTokens: 4096,
      maxOutputTokens: 256,
      keepAliveSeconds: 300,
      fetchImpl: (async () => {
        calls += 1;
        return ollamaResponse({
          text: "You should buy this holding. Cash generation scored 40.",
          citedFactIds: ["test:debt:score", "test:cash:score"],
          numbersUsed: [{ factId: "test:cash:score", value: 40, unit: "score" }],
        });
      }) as typeof fetch,
    });

    expect(calls).toBe(2);
    expect(result.source).toBe("template");
    expect(result.text).toBe(templateScorecardSummary(scorecard()));
    expect(result.aiUnavailableReason).toMatch(/did not pass/i);
  });

  it("rejects malformed output and citations to facts that were not supplied", async () => {
    const outputs = [
      {
        text: "Debt load is stronger. Cash generation is weaker.",
        citedFactIds: ["test:debt:score", "test:cash:score"],
      },
      {
        text: "Debt load is stronger. Cash generation is weaker.",
        citedFactIds: ["invented:fact"],
        numbersUsed: [],
      },
    ];
    let calls = 0;
    const result = await explainScorecard(scorecard(), {
      model: "example-fast-model",
      promptVersion: "ai10/v1",
      temperature: 0.3,
      contextTokens: 4096,
      maxOutputTokens: 256,
      keepAliveSeconds: 300,
      fetchImpl: (async () => ollamaResponse(outputs[calls++]!)) as typeof fetch,
    });

    expect(calls).toBe(2);
    expect(result.source).toBe("template");
    expect(result.attempts[0]?.schemaValid).toBe(false);
    expect(result.attempts[1]?.evidenceCheck).toBe("failed");
  });

  it("uses the template and a fix hint when Ollama is unavailable", async () => {
    const result = await explainScorecard(scorecard(), {
      model: "example-fast-model",
      promptVersion: "ai10/v1",
      temperature: 0.3,
      contextTokens: 4096,
      maxOutputTokens: 256,
      keepAliveSeconds: 300,
      fetchImpl: (async () => {
        const error = new Error("connect failed");
        Object.assign(error, { cause: { code: "ECONNREFUSED" } });
        throw error;
      }) as typeof fetch,
    });

    expect(result.source).toBe("template");
    expect(result.aiUnavailableReason).toMatch(/connection/i);
    expect(result.fixHint).toMatch(/Start Ollama/i);
    expect(result.attempts[0]?.errorCode).toBe("AI_CONNECTION_REFUSED");
    expect(result.attempts).toHaveLength(1);
  });

  it("distinguishes a timeout without claiming that Ollama is stopped", async () => {
    const result = await explainScorecard(scorecard(), {
      model: "example-fast-model",
      promptVersion: "ai10/v1",
      temperature: 0.3,
      contextTokens: 4096,
      maxOutputTokens: 256,
      keepAliveSeconds: 300,
      fetchImpl: (async () => {
        throw new DOMException("request timed out", "TimeoutError");
      }) as typeof fetch,
    });

    expect(result.aiUnavailableReason).toMatch(/timed out/i);
    expect(result.aiUnavailableReason).not.toMatch(/not running/i);
    expect(result.attempts[0]?.errorCode).toBe("AI_TIMEOUT");
  });

  it("reports Ollama 404 body and configured model with a model-specific pull hint", async () => {
    const errorBody = JSON.stringify({
      error: "model 'example-fast-model' not found, try pulling it first",
    });
    const result = await explainScorecard(scorecard(), {
      model: "example-fast-model",
      promptVersion: "ai10/v1",
      temperature: 0.3,
      contextTokens: 4096,
      maxOutputTokens: 256,
      keepAliveSeconds: 300,
      fetchImpl: (async () => new Response(errorBody, { status: 404 })) as typeof fetch,
    });

    expect(result.source).toBe("template");
    expect(result.aiUnavailableReason).toContain('Ollama returned HTTP 404 for model "example-fast-model"');
    expect(result.aiUnavailableReason).toContain(errorBody);
    expect(result.fixHint).toContain("ollama pull example-fast-model");
    expect(result.attempts[0]?.errorMessage).toBe(result.aiUnavailableReason);
    expect(result.attempts[0]?.fixHint).toBe(result.fixHint);
    expect(result.attempts[0]?.errorCode).toBe("AI_MODEL_NOT_INSTALLED");
  });

  it("reports other Ollama HTTP errors separately from connection and timeout failures", async () => {
    const result = await explainScorecard(scorecard(), {
      model: "example-fast-model",
      promptVersion: "ai10/v1",
      temperature: 0.3,
      contextTokens: 4096,
      maxOutputTokens: 256,
      keepAliveSeconds: 300,
      fetchImpl: (async () =>
        new Response(JSON.stringify({ error: "synthetic service failure" }), { status: 503 })) as typeof fetch,
    });

    expect(result.aiUnavailableReason).toMatch(/HTTP 503/);
    expect(result.aiUnavailableReason).not.toMatch(/not running/i);
    expect(result.attempts[0]?.errorCode).toBe("AI_HTTP_ERROR");
  });

  it("disables thinking and applies the configured output cap and keep-alive", async () => {
    let postedBody: Record<string, unknown> | null = null;
    await explainScorecard(scorecard(), {
      model: "example-fast-model",
      promptVersion: "ai10/v1",
      temperature: 0.3,
      contextTokens: 4096,
      maxOutputTokens: 192,
      keepAliveSeconds: 90,
      fetchImpl: (async (_input, init) => {
        postedBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
        return ollamaResponse(validOutput());
      }) as typeof fetch,
    });

    expect(postedBody).toMatchObject({
      think: false,
      keep_alive: 90,
      options: { num_predict: 192 },
    });
  });
});
