import { describe, expect, it } from "vitest";
import {
  buildAi1Input,
  classifyWithAi1,
  evidenceNumbersVerified,
  factIdsVerified,
  type Ai1Output,
} from "@/domain/conformity/ai1";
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
    factId: "fact_trailing_pe",
    label: "trailing price-to-earnings",
    value: 25,
    unit: "ratio",
    period: "2027-01-15",
    source: "price as of 2027-01-15",
    dataGap: false,
  },
];

const VALID_OUTPUT: Ai1Output = {
  bucket: "fits_preference",
  confidence: 0.8,
  evidence: [
    { claim: "Net income is positive and the trailing P/E is 25.", factIds: ["fact_net_income_ttm", "fact_trailing_pe"] },
  ],
  counterEvidence: [],
  needsReview: false,
  rationale: "Durable earnings at a reasonable multiple.",
};

function chatResponse(content: string): Response {
  return new Response(JSON.stringify({ message: { content } }), {
    status: 200,
    headers: { "content-type": "application/json" },
  });
}

const OPTIONS = {
  model: "qwen3.5:9b",
  fitsPreferenceMaxPe: 25,
  autoAcceptConfidence: 0.65,
  temperature: 0.2,
  contextTokens: 32768,
};

const POLICY = { fitsPreferenceMaxPe: 25, autoAcceptConfidence: 0.65 };

describe("AI-1 gateway validation", () => {
  it("accepts output whose cited fact IDs all exist", () => {
    expect(factIdsVerified(VALID_OUTPUT, FACTS)).toBe(true);
  });

  it("rejects an invented fact ID", () => {
    const invented: Ai1Output = {
      ...VALID_OUTPUT,
      evidence: [{ claim: "Revenue is growing.", factIds: ["fact_invented_revenue"] }],
    };
    expect(factIdsVerified(invented, FACTS)).toBe(false);
  });

  it("accepts evidence numbers that match supplied facts", () => {
    expect(evidenceNumbersVerified(VALID_OUTPUT, FACTS, POLICY).verified).toBe(true);
  });

  it("rejects a number the code did not compute", () => {
    const invented: Ai1Output = {
      ...VALID_OUTPUT,
      evidence: [{ claim: "Net income is 7.5 million USD.", factIds: ["fact_net_income_ttm"] }],
    };
    expect(evidenceNumbersVerified(invented, FACTS, POLICY).verified).toBe(false);
  });

  it("rejects a rationale that introduces an unsupplied number", () => {
    const invented: Ai1Output = {
      ...VALID_OUTPUT,
      rationale: "Trades at 42 times earnings.",
    };
    expect(evidenceNumbersVerified(invented, FACTS, POLICY).verified).toBe(false);
  });

  it("never calls the model without computed facts", async () => {
    let called = false;
    const result = await classifyWithAi1(
      buildAi1Input("DEMO", "us_operating_company", [], [], "2027-01-15"),
      [],
      {
        ...OPTIONS,
        fetchImpl: (async () => {
          called = true;
          return chatResponse(JSON.stringify(VALID_OUTPUT));
        }) as unknown as typeof fetch,
      },
    );
    expect(called).toBe(false);
    expect(result.status).toBe("unavailable");
    expect(result.reason).toMatch(/no computed facts/i);
  });

  it("returns a validated result when the model answers correctly", async () => {
    const result = await classifyWithAi1(
      buildAi1Input("DEMO", "us_operating_company", [], FACTS, "2027-01-15"),
      FACTS,
      {
        ...OPTIONS,
        fetchImpl: (async () => chatResponse(JSON.stringify(VALID_OUTPUT))) as unknown as typeof fetch,
      },
    );
    expect(result.status).toBe("ok");
    expect(result.output?.bucket).toBe("fits_preference");
    expect(result.citedFactIds).toEqual(["fact_net_income_ttm", "fact_trailing_pe"]);
    expect(result.numbersVerified).toBe(true);
    expect(result.factIdsVerified).toBe(true);
  });

  it("rejects schema-invalid output after one regeneration", async () => {
    let calls = 0;
    const result = await classifyWithAi1(
      buildAi1Input("DEMO", "us_operating_company", [], FACTS, "2027-01-15"),
      FACTS,
      {
        ...OPTIONS,
        fetchImpl: (async () => {
          calls += 1;
          return chatResponse(JSON.stringify({ bucket: "not_a_bucket" }));
        }) as unknown as typeof fetch,
      },
    );
    expect(calls).toBe(2);
    expect(result.status).toBe("invalid");
    expect(result.output).toBeNull();
  });

  it("rejects an invented fact ID after one regeneration", async () => {
    let calls = 0;
    const result = await classifyWithAi1(
      buildAi1Input("DEMO", "us_operating_company", [], FACTS, "2027-01-15"),
      FACTS,
      {
        ...OPTIONS,
        fetchImpl: (async () => {
          calls += 1;
          return chatResponse(
            JSON.stringify({
              ...VALID_OUTPUT,
              evidence: [{ claim: "Revenue is growing.", factIds: ["fact_invented"] }],
            }),
          );
        }) as unknown as typeof fetch,
      },
    );
    expect(calls).toBe(2);
    expect(result.status).toBe("invalid");
    expect(result.reason).toMatch(/fact ID/i);
  });

  it("degrades to unavailable when Ollama is not running", async () => {
    const result = await classifyWithAi1(
      buildAi1Input("DEMO", "us_operating_company", [], FACTS, "2027-01-15"),
      FACTS,
      {
        ...OPTIONS,
        fetchImpl: (async () => {
          throw new Error("ECONNREFUSED");
        }) as unknown as typeof fetch,
      },
    );
    expect(result.status).toBe("unavailable");
    expect(result.reason).toMatch(/Ollama is not running/i);
    expect(result.fixHint).toMatch(/Start Ollama/i);
  });

  it("injects the configured P/E ceiling into the prompt", async () => {
    let systemPrompt = "";
    await classifyWithAi1(
      buildAi1Input("DEMO", "us_operating_company", [], FACTS, "2027-01-15"),
      FACTS,
      {
        ...OPTIONS,
        fitsPreferenceMaxPe: 30,
        fetchImpl: (async (_url: string, init?: RequestInit) => {
          const body = JSON.parse(String(init?.body)) as {
            messages: Array<{ role: string; content: string }>;
          };
          systemPrompt = body.messages[0]?.content ?? "";
          return chatResponse(JSON.stringify(VALID_OUTPUT));
        }) as unknown as typeof fetch,
      },
    );
    expect(systemPrompt).toContain("trailing P/E 30 or below");
    expect(systemPrompt).not.toContain("trailing P/E 25 or below");
  });
});
