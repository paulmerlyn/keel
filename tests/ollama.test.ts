import { afterEach, describe, expect, it, vi } from "vitest";
import {
  loadSystemPrompt,
  OLLAMA_BASE_URL,
  OLLAMA_SEED,
  OLLAMA_THINK,
  outputJsonSchema,
  promptVersionFor,
  requestOllamaReply,
} from "../scripts/evals/ollama";
import { ai1OutputSchema, ai2OutputSchema } from "../scripts/evals/scoring";
import { z } from "zod";
import { loadEvaluationCases, type Ai1EvaluationCase } from "../scripts/evals/datasets";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("local Ollama request adapter", () => {
  it("loads only the pinned system-instruction block", async () => {
    const prompt = await loadSystemPrompt("ai1");
    expect(prompt).toContain("You are Keel's bucket classifier.");
    expect(prompt).toContain("Return JSON only");
    expect(prompt).toContain("Required output example:");
    expect(prompt).toContain('"bucket"');
    expect(prompt).toContain('"confidence"');
    expect(prompt).toContain('"evidence"');
    expect(prompt).toContain('"counterEvidence"');
    expect(prompt).toContain('"needsReview"');
    expect(prompt).toContain('"rationale"');
    expect(prompt).toContain("trailing P/E 25");
    expect(promptVersionFor("ai1")).toBe("ai1/v2");
    expect(promptVersionFor("ai2")).toBe("ai2/v2");

    const ai2Prompt = await loadSystemPrompt("ai2");
    expect(ai2Prompt).toContain("Never derive a number");
  });

  it("posts JSON-mode requests only to the local Ollama API", async () => {
    const evaluationCases = (await loadEvaluationCases("ai1", "dev")) as Ai1EvaluationCase[];
    const evaluationCase = evaluationCases[0]!;
    const fetchStub = vi.fn().mockResolvedValue(
      Response.json({ message: { content: '{"stub":"model output"}' } }),
    );
    vi.stubGlobal("fetch", fetchStub);

    const systemPrompt = await loadSystemPrompt("ai1");
    const reply = await requestOllamaReply(
      "example-local-model:tag",
      "ai1",
      evaluationCase,
      systemPrompt,
    );

    expect(fetchStub).toHaveBeenCalledOnce();
    expect(fetchStub.mock.calls[0]?.[0]).toBe(`${OLLAMA_BASE_URL}/api/chat`);
    const request = JSON.parse(fetchStub.mock.calls[0]?.[1]?.body as string);
    expect(request.format).toEqual(z.toJSONSchema(ai1OutputSchema));
    expect(request.format).not.toBe("json");
    expect(request).toMatchObject({
      model: "example-local-model:tag",
      stream: false,
      think: OLLAMA_THINK,
      options: { temperature: 0.2, num_ctx: 32768, seed: OLLAMA_SEED },
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: JSON.stringify(evaluationCase.input) },
      ],
    });
    expect(reply).toMatchObject({
      caseId: evaluationCase.caseId,
      responseText: '{"stub":"model output"}',
    });
    expect(reply.latencyMs).toBeGreaterThanOrEqual(0);
    expect(OLLAMA_THINK).toBe(false);
    expect(OLLAMA_SEED).toBe(42);
  });

  it("produces Zod-derived JSON Schema objects for both suites", () => {
    expect(outputJsonSchema("ai1")).toEqual(z.toJSONSchema(ai1OutputSchema));
    expect(outputJsonSchema("ai2")).toEqual(z.toJSONSchema(ai2OutputSchema));
  });
});
