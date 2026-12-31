import { describe, expect, it } from "vitest";
import {
  parseProvenance,
  ProvenanceValidationError,
} from "@/guardrails/provenance";
import { loadDemoPortfolioFixture } from "@/guardrails/demo-fixture";
import {
  assertStartupSafe,
  StartupGuardrailError,
} from "@/guardrails/startup";

const environment = (
  deployment: "local" | "non_local",
  dataSource: "real" | "demo",
) => ({ KEEL_DEPLOYMENT: deployment, KEEL_DATA_SOURCE: dataSource });

describe("provenance and startup guardrails", () => {
  it("loads the synthetic demo fixture through validated provenance", () => {
    const fixture = loadDemoPortfolioFixture();
    expect(fixture.provenance).toEqual({
      source: "demo",
      datasetId: "demo-portfolio",
      datasetVersion: "1",
    });
    expect(fixture.accounts[0]!.positions.length).toBeGreaterThan(0);
  });

  it("rejects missing or ambiguous provenance", () => {
    expect(() => parseProvenance(undefined)).toThrow(ProvenanceValidationError);
    expect(() =>
      parseProvenance({ source: "unknown", datasetId: "demo-portfolio", datasetVersion: "1" }),
    ).toThrow(ProvenanceValidationError);
  });

  it.each([
    ["local", "demo", "demo", true],
    ["local", "real", "demo", true],
    ["non_local", "demo", "demo", true],
    ["non_local", "real", "demo", false],
  ] as const)(
    "handles deployment=%s dataSource=%s provenance=%s",
    (deployment, dataSource, provenanceSource, allowed) => {
      const provenance = {
        source: provenanceSource,
        datasetId: "demo-portfolio",
        datasetVersion: "1",
      };
      if (allowed) {
        expect(assertStartupSafe(environment(deployment, dataSource), provenance)).toEqual(provenance);
      } else {
        expect(() =>
          assertStartupSafe(environment(deployment, dataSource), provenance),
        ).toThrow(StartupGuardrailError);
      }
    },
  );

  it("refuses non-local startup when provenance is missing", () => {
    expect(() =>
      assertStartupSafe(environment("non_local", "demo"), undefined),
    ).toThrow(/provenance is missing or ambiguous/);
  });
});
