import { describe, expect, it } from "vitest";
import { parseEnvironment } from "@/config/environment";
import { assertStartupSafe } from "@/guardrails/startup";
import { loadDemoPortfolioFixture } from "@/guardrails/demo-fixture";

describe("runtime startup assertion", () => {
  it("passes for non_local plus demo provenance", () => {
    const environment = parseEnvironment({ KEEL_DEPLOYMENT: "non_local", KEEL_DATA_SOURCE: "demo" });
    expect(assertStartupSafe(environment, loadDemoPortfolioFixture().provenance).source).toBe("demo");
  });

  it("refuses non_local plus real provenance", () => {
    const environment = parseEnvironment({ KEEL_DEPLOYMENT: "non_local", KEEL_DATA_SOURCE: "demo" });
    expect(() =>
      assertStartupSafe(environment, { source: "real", datasetId: "personal-portfolio", datasetVersion: "1" }),
    ).toThrow(/non-demo dataset provenance/);
  });
});
