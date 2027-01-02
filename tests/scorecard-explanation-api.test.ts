import { afterEach, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { POST as explain } from "@/app/api/v1/scorecards/[ticker]/explanation/route";
import { GET as listScorecards } from "@/app/api/v1/scorecards/route";
import { loadSeedConfig } from "@/config/loader";
import { openKeelDatabase } from "@/db/database";
import type { ScorecardResult } from "@/domain/fundamentals/scorecard";
import {
  scorecardExplanation,
  storeScorecard,
  storeScorecardExplanation,
} from "@/domain/fundamentals/scorecard-store";

const originalDeployment = process.env.KEEL_DEPLOYMENT;
const originalDataSource = process.env.KEEL_DATA_SOURCE;
const originalFetch = globalThis.fetch;

afterEach(() => {
  if (originalDeployment === undefined) delete process.env.KEEL_DEPLOYMENT;
  else process.env.KEEL_DEPLOYMENT = originalDeployment;
  if (originalDataSource === undefined) delete process.env.KEEL_DATA_SOURCE;
  else process.env.KEEL_DATA_SOURCE = originalDataSource;
  globalThis.fetch = originalFetch;
});

function testResult(id: "debt" | "cash" | "roic" | "stability" | "valuation", score: number) {
  return {
    id,
    label: id,
    score,
    status: "scored" as const,
    trafficLight: "green" as const,
    reason: "Computed from synthetic demo facts.",
    inputs: [],
    thresholds: [],
    subscores: [],
  };
}

function result(ticker: string, now: string, score: number): ScorecardResult {
  return {
    ticker,
    status: "scored",
    computedAt: now,
    profileVersion: 1,
    policyVersion: 1,
    computationVersion: "1",
    score,
    trafficLight: "green",
    confidence: 0.8,
    confidenceInputs: {
      testCoverage: 1,
      scoredTestCount: 5,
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
      periodsUsed: ["2026"],
    },
    tests: [
      testResult("debt", score),
      testResult("cash", 80),
      testResult("roic", 75),
      testResult("stability", 70),
      testResult("valuation", 65),
    ],
    dataGaps: [],
  };
}

describe("scorecard explanation API", () => {
  it("preserves a saved explanation when forced regeneration fails", async () => {
    process.env.KEEL_DEPLOYMENT = "local";
    process.env.KEEL_DATA_SOURCE = "demo";
    const database = await openKeelDatabase({ dataSource: "demo" });
    const ticker = `TEST_${randomUUID().replaceAll("-", "").slice(0, 12).toUpperCase()}`;
    const now = new Date().toISOString();
    database.db
      .prepare(
        `INSERT INTO instruments(ticker, name, instrument_type, currency, themes_json, created_at, updated_at)
         VALUES (?, 'Synthetic Regeneration Test', 'us_operating_company', 'USD', '[]', ?, ?)`,
      )
      .run(ticker, now, now);
    const storedScorecard = storeScorecard(
      database,
      result(ticker, "2099-01-01T00:00:00.000Z", 80),
    );
    const auditId = `aic_demo_${randomUUID().replaceAll("-", "")}`;
    database.db
      .prepare(
        `INSERT INTO ai_calls(
          ai_call_id, ai_point, dataset_id, provider, model, prompt_version, schema_version,
          temperature, context_tokens, input_hash, schema_valid, evidence_check, number_check,
          status, created_at
        ) VALUES (?, 'ai10', 'demo-portfolio', 'ollama', 'gemma4:12b', 'ai10/v1',
          'ai10-v1', 0, 100, 'synthetic-hash', 1, 'passed', 'passed', 'succeeded', ?)`,
      )
      .run(auditId, now);
    storeScorecardExplanation(database, {
      scorecardId: storedScorecard.scorecardId,
      text: "The earlier synthetic explanation remains available.",
      source: "ai",
      model: "gemma4:12b",
      promptVersion: "ai10/v1",
      citedFactIds: ["overall:score"],
      numbersVerified: true,
      generatedAt: now,
      aiUnavailableReason: null,
      fixHint: null,
      auditId,
    });
    database.close();

    globalThis.fetch = async () =>
      new Response(JSON.stringify({ error: "model 'gemma4:12b' not found" }), { status: 404 });
    const response = await explain(
      new Request("http://localhost", {
        method: "POST",
        headers: { "x-keel-regenerate": "true" },
      }),
      { params: Promise.resolve({ ticker }) },
    );
    const body = await response.json();
    expect(response.status).toBe(503);
    expect(body.error.code).toBe("AI_EXPLANATION_UNAVAILABLE");
    expect(body.error.message).toContain("gemma4:12b");
    expect(body.error.details.fixHint).toContain("ollama pull gemma4:12b");

    const verificationDatabase = await openKeelDatabase({ dataSource: "demo" });
    expect(scorecardExplanation(verificationDatabase, storedScorecard.scorecardId)).toMatchObject({
      text: "The earlier synthetic explanation remains available.",
      source: "ai",
      auditId,
    });
    const versionCount = verificationDatabase.db
      .prepare("SELECT COUNT(*) AS count FROM scorecard_explanation_versions WHERE scorecard_id = ?")
      .get(storedScorecard.scorecardId) as { count: number };
    expect(versionCount.count).toBe(1);
    verificationDatabase.close();
  });

  it("stores and reuses an explanation, then starts fresh for a recomputed scorecard", async () => {
    process.env.KEEL_DEPLOYMENT = "local";
    process.env.KEEL_DATA_SOURCE = "demo";
    const database = await openKeelDatabase({ dataSource: "demo" });
    const ticker = `TEST_${randomUUID().replaceAll("-", "").slice(0, 12).toUpperCase()}`;
    database.db
      .prepare(
        `INSERT INTO instruments(ticker, name, instrument_type, currency, themes_json, created_at, updated_at)
         VALUES (?, 'Synthetic Scorecard Test', 'us_operating_company', 'USD', '[]', ?, ?)`,
      )
      .run(ticker, new Date().toISOString(), new Date().toISOString());
    const first = storeScorecard(
      database,
      result(ticker, "2099-01-01T00:00:00.000Z", 80),
    );
    storeScorecardExplanation(database, {
      scorecardId: first.scorecardId,
      text: "A stale synthetic template explanation.",
      source: "template",
      model: null,
      promptVersion: null,
      citedFactIds: [],
      numbersVerified: true,
      generatedAt: "2020-01-01T00:00:00.000Z",
      aiUnavailableReason: null,
      fixHint: null,
      auditId: null,
    });
    database.close();

    let calls = 0;
    globalThis.fetch = async () => {
      calls += 1;
      return new Response(
        JSON.stringify({
          message: {
            content: JSON.stringify({
              text: calls === 1
                ? "The supplied tests show several areas of relative strength. This summary describes computed results and does not predict future performance."
                : "The refreshed summary describes several areas of relative strength. It reflects computed results and does not predict future performance.",
              citedFactIds: ["overall:score"],
              numbersUsed: [],
            }),
          },
        }),
        { status: 200 },
      );
    };
    const context = { params: Promise.resolve({ ticker }) };

    const firstResponse = await explain(
      new Request("http://localhost", {
        headers: { "x-keel-queue-wait-ms": "27" },
      }),
      context,
    );
    const firstExplanation = await firstResponse.json();
    expect(firstResponse.status).toBe(200);
    expect(Object.keys(firstExplanation).sort()).toEqual([
      "aiUnavailableReason",
      "auditId",
      "citedFactIds",
      "fixHint",
      "generatedAt",
      "model",
      "numbersVerified",
      "promptVersion",
      "scorecardId",
      "source",
      "text",
    ]);
    expect(firstExplanation).toMatchObject({
      scorecardId: first.scorecardId,
      source: "ai",
      promptVersion: "ai10/v1",
      numbersVerified: true,
    });
    expect(firstExplanation.model).toEqual(expect.any(String));
    expect(firstExplanation.auditId).toMatch(/^aic_/);
    expect(calls).toBe(1);
    const metricsDatabase = await openKeelDatabase({ dataSource: "demo" });
    const metrics = metricsDatabase.db
      .prepare(
        `SELECT model, prompt_version, latency_ms, queue_wait_ms,
                validation_attempt, output_length, output_json, raw_output_local
         FROM ai_calls WHERE ai_call_id = ?`,
      )
      .get(firstExplanation.auditId) as {
      model: string;
      prompt_version: string;
      latency_ms: number;
      queue_wait_ms: number;
      validation_attempt: number;
      output_length: number;
      output_json: string | null;
      raw_output_local: string | null;
    };
    expect(metrics).toMatchObject({
      model: "gemma4:12b",
      prompt_version: "ai10/v1",
      queue_wait_ms: 27,
      validation_attempt: 1,
      output_json: null,
      raw_output_local: null,
    });
    expect(metrics.latency_ms).toBeGreaterThanOrEqual(0);
    expect(metrics.output_length).toBeGreaterThan(0);
    const explanationVersionCount = metricsDatabase.db
      .prepare("SELECT COUNT(*) AS count FROM scorecard_explanation_versions WHERE scorecard_id = ?")
      .get(first.scorecardId) as { count: number };
    expect(explanationVersionCount.count).toBe(2);
    metricsDatabase.close();

    const repeatedResponse = await explain(new Request("http://localhost"), context);
    expect(await repeatedResponse.json()).toEqual(firstExplanation);
    expect(calls).toBe(1);

    const regeneratedResponse = await explain(
      new Request("http://localhost", {
        headers: { "x-keel-regenerate": "true" },
      }),
      context,
    );
    const regenerated = await regeneratedResponse.json();
    expect(regeneratedResponse.status).toBe(200);
    expect(regenerated.source).toBe("ai");
    expect(regenerated.text).toContain("refreshed summary");
    expect(calls).toBe(2);
    const regeneratedDatabase = await openKeelDatabase({ dataSource: "demo" });
    const regeneratedVersionCount = regeneratedDatabase.db
      .prepare("SELECT COUNT(*) AS count FROM scorecard_explanation_versions WHERE scorecard_id = ?")
      .get(first.scorecardId) as { count: number };
    expect(regeneratedVersionCount.count).toBe(3);
    regeneratedDatabase.close();

    const secondDatabase = await openKeelDatabase({ dataSource: "demo" });
    const second = storeScorecard(
      secondDatabase,
      result(ticker, "2099-01-02T00:00:00.000Z", 82),
    );
    secondDatabase.close();
    const recomputedResponse = await explain(new Request("http://localhost"), context);
    const recomputed = await recomputedResponse.json();
    expect(recomputed.scorecardId).toBe(second.scorecardId);
    expect(recomputed.scorecardId).not.toBe(firstExplanation.scorecardId);
    expect(calls).toBe(3);

    const listResponse = await listScorecards();
    const listed = await listResponse.json();
    expect(listed.provenance).toEqual({
      source: "demo",
      datasetId: "demo-portfolio",
      datasetVersion: "1",
    });
    const latest = listed.scorecards.find(
      (scorecard: { ticker: string }) => scorecard.ticker === ticker,
    );
    expect(latest.scorecardId).toBe(second.scorecardId);
    expect(latest.explanation).toEqual(recomputed);
  });

  it("requests the YAML fast model when the active profile contains an older model", async () => {
    process.env.KEEL_DEPLOYMENT = "local";
    process.env.KEEL_DATA_SOURCE = "demo";
    const database = await openKeelDatabase({ dataSource: "demo" });
    const ticker = `TEST_${randomUUID().replaceAll("-", "").slice(0, 12).toUpperCase()}`;
    const profileRow = database.db
      .prepare("SELECT profile_version, params_json FROM policy_profiles WHERE active = 1")
      .get() as { profile_version: number; params_json: string } | undefined;
    if (!profileRow) {
      database.close();
      throw new Error("The demo database needs a synthetic holding and active profile.");
    }

    database.db
      .prepare(
        `INSERT INTO instruments(ticker, name, instrument_type, currency, themes_json, created_at, updated_at)
         VALUES (?, 'Synthetic Scorecard Test', 'us_operating_company', 'USD', '[]', ?, ?)`,
      )
      .run(ticker, new Date().toISOString(), new Date().toISOString());
    storeScorecard(
      database,
      result(ticker, "2099-01-03T00:00:00.000Z", 80),
    );
    const staleProfileParams = JSON.parse(profileRow.params_json) as {
      ai: { model: { fast: string } };
    };
    staleProfileParams.ai.model.fast = "qwen3.5:9b";
    database.db
      .prepare("UPDATE policy_profiles SET params_json = ? WHERE profile_version = ?")
      .run(JSON.stringify(staleProfileParams), profileRow.profile_version);
    database.close();

    let requestedModel: string | null = null;
    globalThis.fetch = async (_input, init) => {
      const body = JSON.parse(String(init?.body)) as { model?: unknown };
      if (typeof body.model !== "string") throw new Error("The Ollama request omitted its model.");
      requestedModel = body.model;
      return new Response(
        JSON.stringify({
          message: {
            content: JSON.stringify({
              text: "The supplied tests show several areas of relative strength. This summary describes computed results and does not predict future performance.",
              citedFactIds: ["overall:score"],
              numbersUsed: [],
            }),
          },
        }),
        { status: 200 },
      );
    };

    try {
      const response = await explain(
        new Request("http://localhost"),
        { params: Promise.resolve({ ticker }) },
      );
      const seed = await loadSeedConfig(process.cwd());
      expect(response.status).toBe(200);
      expect(requestedModel).toBe(seed.ai.model.fast);
      expect(requestedModel).toBe("gemma4:12b");
    } finally {
      const restoreDatabase = await openKeelDatabase({ dataSource: "demo" });
      restoreDatabase.db
        .prepare("UPDATE policy_profiles SET params_json = ? WHERE profile_version = ?")
        .run(profileRow.params_json, profileRow.profile_version);
      restoreDatabase.close();
    }
  });
});
