import { describe, expect, it } from "vitest";
import { checkEvidenceNumbers, checkText } from "@/domain/conformity/number-check";
import type { ComputedFact } from "@/domain/fundamentals/facts";

const FACTS: ComputedFact[] = [
  {
    factId: "fact_net_income_ttm",
    label: "trailing-twelve-month net income",
    value: 2_000_000_000,
    unit: "usd",
    period: "2027-01-15",
    source: "SEC accession 0000000000-00-000001",
    dataGap: false,
  },
  {
    factId: "fact_revenue_ttm",
    label: "trailing-twelve-month revenue",
    value: 12_000_000_000,
    unit: "usd",
    period: "2027-01-15",
    source: "SEC accession 0000000000-00-000001",
    dataGap: false,
  },
  {
    factId: "fact_trailing_pe",
    label: "trailing price-to-earnings",
    value: 18.5,
    unit: "ratio",
    period: "2027-01-15",
    source: "price as of 2027-01-15",
    dataGap: false,
  },
];

const POLICY = { fitsPreferenceMaxPe: 25, autoAcceptConfidence: 0.65 };

function check(text: string, policy = POLICY) {
  return checkText(text, FACTS, policy);
}

describe("AI-1 number checker", () => {
  it("accepts the configured P/E ceiling named in a claim", () => {
    expect(check("P/E is below the 25 ceiling.").offendingTokens).toEqual([]);
  });

  it("changes the allowed policy number when the ceiling changes", () => {
    expect(check("P/E is below the 25 ceiling.").offendingTokens).toEqual([]);
    // With a ceiling of 30, 25 is no longer a supplied policy number.
    expect(check("P/E is below the 25 ceiling.", { fitsPreferenceMaxPe: 30, autoAcceptConfidence: 0.65 }).offendingTokens).toEqual([
      "25",
    ]);
    expect(check("P/E is below the 30 ceiling.", { fitsPreferenceMaxPe: 30, autoAcceptConfidence: 0.65 }).offendingTokens).toEqual([]);
  });

  it("accepts millions-to-billions conversion and rounding", () => {
    // 2,000,000,000 dollars is 2 billion, 2.0 billion, or 2000 million.
    expect(check("Net income is 2 billion USD.").offendingTokens).toEqual([]);
    expect(check("Net income is 2.0 billion USD.").offendingTokens).toEqual([]);
    expect(check("Net income is 2000 million USD.").offendingTokens).toEqual([]);
    expect(check("Net income is $2,000,000,000.").offendingTokens).toEqual([]);
  });

  it("accepts legitimate rounding of a supplied value", () => {
    // 18.5 rounds to 19 or 18.5; both are within tolerance of the supplied fact.
    expect(check("Trailing P/E is 18.5.").offendingTokens).toEqual([]);
    expect(check("Trailing P/E is about 19.").offendingTokens).toEqual([]);
  });

  it("accepts supplied dates and years", () => {
    expect(check("The period ended 2027-01-15.").offendingTokens).toEqual([]);
    expect(check("Fiscal 2027 figures.").offendingTokens).toEqual([]);
  });

  it("rejects a date or year that was not supplied", () => {
    expect(check("The period ended 2024-06-30.").offendingTokens).toEqual(["2024-06-30"]);
    expect(check("Fiscal 2019 figures.").offendingTokens).toEqual(["2019"]);
  });

  it("rejects an invented revenue figure", () => {
    expect(check("Revenue is 9.9 billion USD.").offendingTokens).toEqual(["9.9"]);
  });

  it("rejects an invented P/E", () => {
    expect(check("Trailing P/E is 42.").offendingTokens).toEqual(["42"]);
  });

  it("rejects an invented growth rate", () => {
    expect(check("Revenue grew 30% year over year.").offendingTokens).toEqual(["30%"]);
  });

  it("rejects an invented debt figure", () => {
    expect(check("Total debt is 3.5 billion USD.").offendingTokens).toEqual(["3.5"]);
  });

  it("rejects a price target", () => {
    expect(check("A fair price target is $250.").offendingTokens).toEqual(["$250"]);
  });

  it("rejects a percentage that does not match a supplied percentage fact", () => {
    expect(check("Margins are 15%.").offendingTokens).toEqual(["15%"]);
  });

  it("accepts a percentage that matches a supplied percentage fact", () => {
    const withPct: ComputedFact[] = [
      ...FACTS,
      {
        factId: "fact_operating_margin",
        label: "operating margin",
        value: 23.4,
        unit: "pct",
        period: "2027-01-15",
        source: "SEC accession 0000000000-00-000001",
        dataGap: false,
      },
    ];
    expect(checkText("Operating margin is 23.4%.", withPct, POLICY).offendingTokens).toEqual([]);
    // A dollar fact of the same magnitude must not satisfy a percentage claim.
    expect(checkText("Operating margin is 23.4%.", FACTS, POLICY).offendingTokens).toEqual([
      "23.4%",
    ]);
  });

  it("does not treat a year-shaped quantity as a period year", () => {
    // 2027 is a supplied period year, but "2027 million" is a dollar figure.
    expect(check("Revenue is 2027 million USD.").offendingTokens).toEqual(["2027"]);
    expect(check("Revenue is 2027 billion USD.").offendingTokens).toEqual(["2027"]);
    // A bare year in a period sentence is still allowed.
    expect(check("Fiscal 2027 figures.").offendingTokens).toEqual([]);
  });

  it("accepts the configured confidence threshold named in a rationale", () => {
    // The prompt tells the model to flag review below the auto-accept
    // threshold, and models cite that number when explaining the flag.
    expect(
      check("Confidence is below the 0.65 threshold, so this needs review.").offendingTokens,
    ).toEqual([]);
  });

  it("rejects a threshold-like number that is not the configured one", () => {
    expect(
      check("Confidence is below the 0.80 threshold, so this needs review.").offendingTokens,
    ).toEqual(["0.80"]);
  });

  it("changes the allowed confidence threshold when the setting changes", () => {
    const policy = { fitsPreferenceMaxPe: 25, autoAcceptConfidence: 0.8 };
    expect(
      checkText("Confidence is below the 0.8 threshold.", FACTS, policy).offendingTokens,
    ).toEqual([]);
    expect(
      checkText("Confidence is below the 0.65 threshold.", FACTS, policy).offendingTokens,
    ).toEqual(["0.65"]);
  });

  it("allows a number that appears inside a supplied text fact", () => {
    const withSector: ComputedFact[] = [
      ...FACTS,
      {
        factId: "fact_industry",
        label: "industry description",
        value: null,
        unit: "text",
        period: null,
        source: "SEC SIC 7372",
        dataGap: false,
        note: "Example Prepackaged Software 7372",
      },
    ];
    expect(checkText("Industry is Example Prepackaged Software 7372.", withSector, POLICY).offendingTokens).toEqual([]);
    // A number that is not in the supplied text is still rejected.
    expect(checkText("Industry is Example Prepackaged Software 9999.", withSector, POLICY).offendingTokens).toEqual(["9999"]);
  });

  it("identifies the offending tokens and the text containing them", () => {
    const result = checkEvidenceNumbers(
      {
        evidence: ["Net income is 2 billion USD.", "Revenue is 9.9 billion USD."],
        counterEvidence: ["Debt is 3.5 billion USD."],
        rationale: "Trades at 42 times earnings.",
      },
      FACTS,
      POLICY,
    );

    expect(result.verified).toBe(false);
    expect(result.offendingTokens).toEqual(["9.9", "3.5", "42"]);
    expect(result.offendingTexts).toContain("Revenue is 9.9 billion USD.");
    expect(result.offendingTexts).toContain("Debt is 3.5 billion USD.");
    expect(result.offendingTexts).toContain("Trades at 42 times earnings.");
  });

  it("passes when every number is supplied or a legitimate restatement", () => {
    const result = checkEvidenceNumbers(
      {
        evidence: ["Net income is 2 billion USD for the period ended 2027-01-15."],
        counterEvidence: ["Trailing P/E is 18.5, below the 25 ceiling."],
        rationale: "Durable earnings at a reasonable multiple.",
      },
      FACTS,
      POLICY,
    );
    expect(result.verified).toBe(true);
    expect(result.offendingTokens).toEqual([]);
  });
});
