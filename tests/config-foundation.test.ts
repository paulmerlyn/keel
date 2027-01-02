import { readFileSync } from "node:fs";
import { parse } from "yaml";
import { describe, expect, it } from "vitest";
import {
  ConfigValidationError,
  loadSeedConfig,
  resolveProfileConfig,
  validateKeelConfig,
  validateRegistryCompleteness,
} from "@/config/loader";
import { parameterRegistry } from "@/config/registry";

describe("configuration foundation", () => {
  it("loads and validates the committed seed profile", async () => {
    const config = await loadSeedConfig();
    expect(config.profile.version).toBe(1);
    expect(config.policy.fitsPreference.targetPct).toBe(38);
    expect(config.actionQueue.assertivenessMode).toBe("sized_with_funding");
  });

  it("rejects bucket targets that do not sum to 100", async () => {
    const seed = parse(readFileSync("keel.config.yaml", "utf8"));
    seed.policy.speculativeTail.targetPct = 8;
    expect(() => validateKeelConfig(seed)).toThrow(ConfigValidationError);
  });

  it("rejects bucket minimums above targets or maximums", async () => {
    const seed = parse(readFileSync("keel.config.yaml", "utf8"));
    seed.policy.cash.minPct = 16;
    expect(() => validateKeelConfig(seed)).toThrow(ConfigValidationError);
  });

  it("rejects scorecard weights that do not sum to 100", async () => {
    const seed = parse(readFileSync("keel.config.yaml", "utf8"));
    seed.scorecard.testWeight.valuation = 21;
    expect(() => validateKeelConfig(seed)).toThrow(ConfigValidationError);
  });

  it("fills new scorecard parameters from the seed without replacing active profile values", async () => {
    const seed = await loadSeedConfig();
    const olderProfile = structuredClone(seed);
    const oldScorecard = olderProfile.scorecard as Record<string, unknown>;
    delete oldScorecard.historyYears;
    delete oldScorecard.minAnnualObservations;
    delete oldScorecard.cashWindowYears;
    delete oldScorecard.lossYearPenaltyPoints;
    delete oldScorecard.valuationExcellentPe;
    delete oldScorecard.minScoredTests;
    delete oldScorecard.debtSubWeight;
    delete oldScorecard.cashSubWeight;
    delete oldScorecard.effectiveTaxRateMinPct;
    delete oldScorecard.effectiveTaxRateMaxPct;
    delete oldScorecard.minInvestedCapitalPctOfAssets;
    delete oldScorecard.financialSicRanges;
    delete oldScorecard.confidenceWeight;
    olderProfile.scorecard.maxPe = 40;

    const resolved = resolveProfileConfig(seed, olderProfile);
    expect(resolved.scorecard.historyYears).toBe(5);
    expect(resolved.scorecard.maxPe).toBe(40);
  });

  it("contains every leaf parameter in the seed config", async () => {
    const seed = parse(readFileSync("keel.config.yaml", "utf8"));
    expect(validateRegistryCompleteness(seed)).toEqual([]);
  });

  it("contains parameter metadata for the documented registry rows", () => {
    expect(parameterRegistry.length).toBeGreaterThan(70);
    expect(parameterRegistry.find((entry) => entry.key === "classification.fitsPreferenceMaxPe")?.defaultValue).toBe(25);
    expect(parameterRegistry.find((entry) => entry.key === "actionQueue.assertivenessMode")?.defaultValue).toBe("sized_with_funding");
  });

  it("covers documented parameter keys with registry entries or wildcard rows", () => {
    const markdown = readFileSync("docs/parameters.md", "utf8");
    const documented = [...markdown.matchAll(/`([^`]+)`/g)]
      .map((match) => match[1]!)
      .filter((key) => /^[a-zA-Z][a-zA-Z0-9_.*]+$/.test(key) && key.includes(".") && !key.endsWith(".md") && !key.endsWith(".yaml") && !key.includes("/"));
    const registered = new Set(parameterRegistry.map((entry) => entry.key));
    const missing = [...new Set(documented)].filter((key) => {
      if (registered.has(key)) return false;
      return ![...registered].some((entry) => {
        if (!entry.includes("*")) return false;
        const escaped = entry.split("*").map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("[^.]+");
        return new RegExp(`^${escaped}$`).test(key);
      });
    });
    expect(missing).toEqual([]);
  });
});
