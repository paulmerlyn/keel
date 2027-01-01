import { afterEach, describe, expect, it } from "vitest";
import { GET as latestRoute } from "@/app/api/v1/conformity/latest/route";
import { POST as runRoute } from "@/app/api/v1/conformity/run/route";

const originalDeployment = process.env.KEEL_DEPLOYMENT;
const originalDataSource = process.env.KEEL_DATA_SOURCE;

afterEach(() => {
  if (originalDeployment === undefined) delete process.env.KEEL_DEPLOYMENT;
  else process.env.KEEL_DEPLOYMENT = originalDeployment;
  if (originalDataSource === undefined) delete process.env.KEEL_DATA_SOURCE;
  else process.env.KEEL_DATA_SOURCE = originalDataSource;
});

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

describe("conformity API snapshot dates", () => {
  it("returns asOf as a date and computedAt as a timestamp", async () => {
    process.env.KEEL_DEPLOYMENT = "local";
    process.env.KEEL_DATA_SOURCE = "demo";

    const response = await runRoute(
      new Request("http://localhost:3000/api/v1/conformity/run", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      }),
    );
    const body = await response.json();

    expect(response.status).toBe(201);
    expect(body.asOf).toMatch(DATE_ONLY);
    expect(new Date(body.computedAt).toISOString()).toBe(body.computedAt);
    // The as-of date is the positions' date, never the run timestamp.
    expect(body.asOf).not.toBe(body.computedAt);
  });

  it("returns the same date shape from the latest endpoint", async () => {
    process.env.KEEL_DEPLOYMENT = "local";
    process.env.KEEL_DATA_SOURCE = "demo";

    const response = await latestRoute(
      new Request("http://localhost:3000/api/v1/conformity/latest"),
    );
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.asOf).toMatch(DATE_ONLY);
    expect(new Date(body.computedAt).toISOString()).toBe(body.computedAt);
  });
});

describe("skippedRules response shape", () => {
  it("pins the undeclared skippedRules field on POST /conformity/run", async () => {
    process.env.KEEL_DEPLOYMENT = "local";
    process.env.KEEL_DATA_SOURCE = "demo";

    const response = await runRoute(
      new Request("http://localhost:3000/api/v1/conformity/run", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      }),
    );
    const body = await response.json();

    // OpenAPI 1.3.0 does not declare skippedRules. This test pins the shape
    // the endpoint actually returns so the contract can be revised to match.
    expect(Array.isArray(body.skippedRules)).toBe(true);
    expect(body.skippedRules.length).toBeGreaterThan(0);
    for (const entry of body.skippedRules) {
      expect(Object.keys(entry).sort()).toEqual(["reason", "rule"]);
      expect(typeof entry.rule).toBe("string");
      expect(typeof entry.reason).toBe("string");
    }
    expect(body.skippedRules).toContainEqual(
      expect.objectContaining({ rule: "theme_cap" }),
    );
  });
});
