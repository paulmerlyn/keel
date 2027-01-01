import { describe, expect, it } from "vitest";
import { loadSeedConfig } from "@/config/loader";
import { evaluate, type EnginePosition } from "@/domain/conformity/engine";

const policy = await loadSeedConfig(process.cwd());

function position(
  ticker: string,
  bucket: EnginePosition["bucket"],
  valueUsdCents: number,
  instrumentType = "us_operating_company",
  themes: string[] = [],
): EnginePosition {
  return {
    ticker,
    accountId: "acct_test",
    marketValueUsdCents: valueUsdCents,
    bucket,
    instrumentType,
    themes,
  };
}

/**
 * The Section 3 worked example: a fictional $100,000 portfolio in band.
 * Each bucket is spread across several tickers so no single company breaches
 * the 5% single-name cap.
 */
function workedExample(): EnginePosition[] {
  return [
    position("AAA", "fits_preference", 500_000),
    position("BBB", "fits_preference", 500_000),
    position("CCC", "fits_preference", 500_000),
    position("DDD", "fits_preference", 500_000),
    position("EEE", "fits_preference", 500_000),
    position("FFF", "fits_preference", 500_000),
    position("GGG", "fits_preference", 500_000),
    position("HHH", "fits_preference", 500_000),
    position("III", "quality_expensive", 500_000),
    position("JJJ", "quality_expensive", 500_000),
    position("KKK", "quality_expensive", 500_000),
    position("LLL", "quality_expensive", 500_000),
    position("MMM", "quality_expensive", 500_000),
    position("TAIL1", "speculative_tail", 400_000),
    position("TAIL2", "speculative_tail", 400_000),
    position("BOND1", "diversifiers", 425_000, "bond_fund"),
    position("BOND2", "diversifiers", 425_000, "bond_fund"),
    position("BOND3", "diversifiers", 425_000, "bond_fund"),
    position("BOND4", "diversifiers", 425_000, "bond_fund"),
    position("CASH", "cash", 1_000_000, "money_market_fund"),
  ];
}

describe("conformity engine", () => {
  it("scores the worked example 100 with every bucket in band", () => {
    const result = evaluate(workedExample(), policy);
    expect(result.score).toBe(100);
    expect(result.violations).toEqual([]);
    expect(result.totalValueUsdCents).toBe(10_000_000);
  });

  it("penalizes a speculative tail at 12% against the 10% cap", () => {
    const positions = [
      position("AAA", "fits_preference", 500_000),
      position("BBB", "fits_preference", 500_000),
      position("CCC", "fits_preference", 500_000),
      position("DDD", "fits_preference", 500_000),
      position("EEE", "fits_preference", 500_000),
      position("FFF", "fits_preference", 500_000),
      position("GGG", "fits_preference", 500_000),
      position("HHH", "fits_preference", 500_000),
      position("III", "quality_expensive", 500_000),
      position("JJJ", "quality_expensive", 500_000),
      position("KKK", "quality_expensive", 500_000),
      position("LLL", "quality_expensive", 500_000),
      position("MMM", "quality_expensive", 500_000),
      position("TAIL1", "speculative_tail", 400_000),
      position("TAIL2", "speculative_tail", 400_000),
      position("TAIL3", "speculative_tail", 400_000),
      position("BOND1", "diversifiers", 325_000, "bond_fund"),
      position("BOND2", "diversifiers", 325_000, "bond_fund"),
      position("BOND3", "diversifiers", 325_000, "bond_fund"),
      position("BOND4", "diversifiers", 325_000, "bond_fund"),
      position("CASH", "cash", 1_000_000, "money_market_fund"),
    ];
    const result = evaluate(positions, policy);
    const tail = result.violations.find((violation) => violation.rule === "speculative_tail_cap");
    expect(tail).toBeDefined();
    expect(tail?.distancePp).toBe(2);
    // weight 2, tolerance 3 pp, linear: 2 * (2/3) = 1.33
    expect(tail?.pointsLost).toBeCloseTo(1.33, 2);
    // The theme cap is skipped (no theme tags), so the denominator is 9, not
    // the 12 the spec quotes for all nine rules: 100 * (1 - 1.33/9) ≈ 85.2.
    expect(result.evaluatedRules.reduce((sum, rule) => sum + rule.weight, 0)).toBe(9);
    expect(result.score).toBeCloseTo(85.2, 1);
  });

  it("breaches the single-name cap for a company at 9.5%", () => {
    const positions = [
      position("ACME", "fits_preference", 950_000),
      position("AAA", "fits_preference", 500_000),
      position("BBB", "fits_preference", 500_000),
      position("CCC", "fits_preference", 500_000),
      position("DDD", "fits_preference", 500_000),
      position("EEE", "fits_preference", 500_000),
      position("FFF", "fits_preference", 500_000),
      position("GGG", "fits_preference", 500_000),
      position("III", "quality_expensive", 500_000),
      position("JJJ", "quality_expensive", 500_000),
      position("KKK", "quality_expensive", 500_000),
      position("LLL", "quality_expensive", 500_000),
      position("MMM", "quality_expensive", 500_000),
      position("TAIL1", "speculative_tail", 350_000),
      position("TAIL2", "speculative_tail", 350_000),
      position("BOND1", "diversifiers", 400_000, "bond_fund"),
      position("BOND2", "diversifiers", 400_000, "bond_fund"),
      position("BOND3", "diversifiers", 400_000, "bond_fund"),
      position("BOND4", "diversifiers", 400_000, "bond_fund"),
      position("CASH", "cash", 1_000_000, "money_market_fund"),
    ];
    const result = evaluate(positions, policy);
    const cap = result.violations.find((violation) => violation.rule === "single_name_cap");
    expect(cap).toBeDefined();
    expect(cap?.positions).toEqual(["ACME"]);
    expect(cap?.distancePp).toBeGreaterThan(4);
  });

  it("does not breach the single-name cap for cash, gold, ETF, or mutual fund at 9.5%", () => {
    for (const instrumentType of ["money_market_fund", "bond_fund", "etf"]) {
      const positions = [
        position("BIGFUND", "diversifiers", 950_000, instrumentType),
        position("AAA", "fits_preference", 500_000),
        position("BBB", "fits_preference", 500_000),
        position("CCC", "fits_preference", 500_000),
        position("DDD", "fits_preference", 500_000),
        position("EEE", "fits_preference", 500_000),
        position("FFF", "fits_preference", 500_000),
        position("GGG", "fits_preference", 500_000),
        position("HHH", "fits_preference", 500_000),
        position("III", "quality_expensive", 500_000),
        position("JJJ", "quality_expensive", 500_000),
        position("KKK", "quality_expensive", 500_000),
        position("LLL", "quality_expensive", 500_000),
        position("MMM", "quality_expensive", 500_000),
        position("TAIL1", "speculative_tail", 350_000),
        position("TAIL2", "speculative_tail", 350_000),
        position("BOND1", "diversifiers", 400_000, "bond_fund"),
        position("BOND2", "diversifiers", 400_000, "bond_fund"),
        position("BOND3", "diversifiers", 400_000, "bond_fund"),
        position("CASH", "cash", 1_000_000, "money_market_fund"),
      ];
      const result = evaluate(positions, policy);
      const cap = result.violations.find(
        (violation) => violation.rule === "single_name_cap" && violation.positions.includes("BIGFUND"),
      );
      expect(cap).toBeUndefined();
    }
  });

  it("aggregates the same company across accounts", () => {
    const positions = [
      position("ACME", "fits_preference", 500_000),
      { ...position("ACME", "fits_preference", 500_000), accountId: "acct_other" },
      position("AAA", "fits_preference", 500_000),
      position("BBB", "fits_preference", 500_000),
      position("CCC", "fits_preference", 500_000),
      position("DDD", "fits_preference", 500_000),
      position("EEE", "fits_preference", 500_000),
      position("FFF", "fits_preference", 500_000),
      position("III", "quality_expensive", 500_000),
      position("JJJ", "quality_expensive", 500_000),
      position("KKK", "quality_expensive", 500_000),
      position("LLL", "quality_expensive", 500_000),
      position("MMM", "quality_expensive", 500_000),
      position("TAIL1", "speculative_tail", 350_000),
      position("TAIL2", "speculative_tail", 350_000),
      position("BOND1", "diversifiers", 400_000, "bond_fund"),
      position("BOND2", "diversifiers", 400_000, "bond_fund"),
      position("BOND3", "diversifiers", 400_000, "bond_fund"),
      position("BOND4", "diversifiers", 400_000, "bond_fund"),
      position("CASH", "cash", 1_000_000, "money_market_fund"),
    ];
    const result = evaluate(positions, policy);
    const cap = result.violations.find((violation) => violation.rule === "single_name_cap");
    expect(cap?.positions).toEqual(["ACME"]);
    expect(cap?.weightPct).toBeGreaterThan(5);
  });

  it("skips the theme cap and says so when no theme tags exist", () => {
    const result = evaluate(workedExample(), policy);
    expect(result.skippedRules.some((rule) => rule.rule === "theme_cap")).toBe(true);
    expect(result.evaluatedRules.some((rule) => rule.rule === "theme_cap")).toBe(false);
  });

  it("evaluates the theme cap when theme tags exist", () => {
    const positions = [
      position("AAA", "fits_preference", 500_000, "us_operating_company", ["ai_datacenter"]),
      position("BBB", "fits_preference", 500_000, "us_operating_company", ["ai_datacenter"]),
      position("CCC", "fits_preference", 500_000, "us_operating_company", ["ai_datacenter"]),
      position("DDD", "fits_preference", 500_000, "us_operating_company", ["ai_datacenter"]),
      position("EEE", "fits_preference", 500_000, "us_operating_company", ["ai_datacenter"]),
      position("FFF", "fits_preference", 500_000, "us_operating_company", ["ai_datacenter"]),
      position("GGG", "fits_preference", 500_000, "us_operating_company", ["ai_datacenter"]),
      position("HHH", "fits_preference", 500_000, "us_operating_company", ["ai_datacenter"]),
      position("III", "quality_expensive", 500_000, "us_operating_company", ["ai_datacenter"]),
      position("JJJ", "quality_expensive", 500_000, "us_operating_company", ["ai_datacenter"]),
      position("KKK", "quality_expensive", 500_000, "us_operating_company", ["ai_datacenter"]),
      position("LLL", "quality_expensive", 500_000, "us_operating_company", ["ai_datacenter"]),
      position("MMM", "quality_expensive", 500_000, "us_operating_company", ["ai_datacenter"]),
      position("TAIL1", "speculative_tail", 350_000),
      position("TAIL2", "speculative_tail", 350_000),
      position("BOND1", "diversifiers", 400_000, "bond_fund"),
      position("BOND2", "diversifiers", 400_000, "bond_fund"),
      position("BOND3", "diversifiers", 400_000, "bond_fund"),
      position("BOND4", "diversifiers", 400_000, "bond_fund"),
      position("CASH", "cash", 1_000_000, "money_market_fund"),
    ];
    const result = evaluate(positions, policy);
    const theme = result.violations.find((violation) => violation.rule === "theme_cap");
    expect(theme).toBeDefined();
    expect(theme?.weightPct).toBeGreaterThan(55);
  });

  it("flags a position below the minimum meaningful position without a score penalty", () => {
    const positions = [
      ...workedExample(),
      position("TINY", "fits_preference", 10_000),
    ];
    const result = evaluate(positions, policy);
    const tiny = result.violations.find((violation) => violation.rule === "min_meaningful_position");
    expect(tiny).toBeDefined();
    expect(tiny?.pointsLost).toBe(0);
  });

  it("uses the profile's weights and tolerances rather than hard-coded values", () => {
    const stricter = structuredClone(policy);
    stricter.conformity.ruleWeight.speculativeTailCap = 4;
    const positions = [
      position("AAA", "fits_preference", 500_000),
      position("BBB", "fits_preference", 500_000),
      position("CCC", "fits_preference", 500_000),
      position("DDD", "fits_preference", 500_000),
      position("EEE", "fits_preference", 500_000),
      position("FFF", "fits_preference", 500_000),
      position("GGG", "fits_preference", 500_000),
      position("HHH", "fits_preference", 500_000),
      position("III", "quality_expensive", 500_000),
      position("JJJ", "quality_expensive", 500_000),
      position("KKK", "quality_expensive", 500_000),
      position("LLL", "quality_expensive", 500_000),
      position("MMM", "quality_expensive", 500_000),
      position("TAIL1", "speculative_tail", 600_000),
      position("TAIL2", "speculative_tail", 600_000),
      position("BOND1", "diversifiers", 325_000, "bond_fund"),
      position("BOND2", "diversifiers", 325_000, "bond_fund"),
      position("BOND3", "diversifiers", 325_000, "bond_fund"),
      position("BOND4", "diversifiers", 325_000, "bond_fund"),
      position("CASH", "cash", 1_000_000, "money_market_fund"),
    ];
    const base = evaluate(positions, policy);
    const changed = evaluate(positions, stricter);
    expect(changed.score).toBeLessThan(base.score);
  });

  it("evaluates in under 100 ms", () => {
    const positions = workedExample();
    const startedAt = performance.now();
    evaluate(positions, policy);
    expect(performance.now() - startedAt).toBeLessThan(100);
  });
});
