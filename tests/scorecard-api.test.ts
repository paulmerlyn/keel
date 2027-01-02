import { afterEach, describe, expect, it } from "vitest";
import { GET as getScorecard } from "@/app/api/v1/scorecards/[ticker]/route";
import { POST as createScorecard } from "@/app/api/v1/scorecards/route";
import { openKeelDatabase } from "@/db/database";

const originalDeployment = process.env.KEEL_DEPLOYMENT;
const originalDataSource = process.env.KEEL_DATA_SOURCE;

afterEach(() => {
  if (originalDeployment === undefined) delete process.env.KEEL_DEPLOYMENT;
  else process.env.KEEL_DEPLOYMENT = originalDeployment;
  if (originalDataSource === undefined) delete process.env.KEEL_DATA_SOURCE;
  else process.env.KEEL_DATA_SOURCE = originalDataSource;
});

function scorecardRequest(ticker: string): Request {
  return new Request("http://localhost/api/v1/scorecards", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ ticker }),
  });
}

describe("scorecard API", () => {
  it("stores a synthetic demo scorecard, returns the latest, and keeps history append-only", async () => {
    process.env.KEEL_DEPLOYMENT = "local";
    process.env.KEEL_DATA_SOURCE = "demo";
    const originalFetch = globalThis.fetch;
    globalThis.fetch = async () => {
      throw new Error("Scorecard computation must not make a network request.");
    };

    try {
      const firstResponse = await createScorecard(scorecardRequest("DEMO_EXAMPLE_COMPAN_A"));
      const first = await firstResponse.json();
      expect(firstResponse.status).toBe(201);
      expect(Object.keys(first).sort()).toEqual([
        "computationVersion",
        "computedAt",
        "confidence",
        "confidenceInputs",
        "dataGaps",
        "overallThresholds",
        "policyVersion",
        "profileVersion",
        "provenance",
        "score",
        "scorecardId",
        "status",
        "tests",
        "ticker",
        "trafficLight",
      ]);
      expect(first.provenance.source).toBe("demo");
      expect(first.provenance.datasetId).toBe("demo-portfolio");
      expect(first.computationVersion).toBe("1");
      expect(first.tests).toHaveLength(5);

      await new Promise((resolve) => setTimeout(resolve, 5));
      const secondResponse = await createScorecard(scorecardRequest("DEMO_EXAMPLE_COMPAN_A"));
      const second = await secondResponse.json();
      expect(secondResponse.status).toBe(201);
      expect(second.scorecardId).not.toBe(first.scorecardId);

      const latestResponse = await getScorecard(
        new Request("http://localhost/api/v1/scorecards/DEMO_EXAMPLE_COMPAN_A"),
        { params: Promise.resolve({ ticker: "DEMO_EXAMPLE_COMPAN_A" }) },
      );
      const latest = await latestResponse.json();
      expect(latestResponse.status).toBe(200);
      expect(latest).toEqual(second);

      const database = await openKeelDatabase({ dataSource: "demo" });
      try {
        expect(() =>
          database.db
            .prepare("UPDATE scorecards SET confidence = confidence WHERE scorecard_id = ?")
            .run(second.scorecardId),
        ).toThrow(/append-only/i);
      } finally {
        database.close();
      }
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it("refuses real data in a non-local deployment", async () => {
    process.env.KEEL_DEPLOYMENT = "non_local";
    process.env.KEEL_DATA_SOURCE = "real";

    const response = await createScorecard(scorecardRequest("SYNTH"));
    const body = await response.json();

    expect(response.status).toBe(503);
    expect(body.error.code).toBe("CONFIG_VALIDATION");
  });

  it("rejects invalid tickers before opening a database", async () => {
    process.env.KEEL_DEPLOYMENT = "local";
    process.env.KEEL_DATA_SOURCE = "demo";

    const response = await createScorecard(scorecardRequest("bad ticker"));
    const body = await response.json();

    expect(response.status).toBe(400);
    expect(body.error.code).toBe("BAD_REQUEST");
  });
});
