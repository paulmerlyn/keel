import { afterEach, describe, expect, it, vi } from "vitest";
import {
  loadSystemPrompt,
  OLLAMA_BASE_URL,
  OLLAMA_SEED,
  OLLAMA_THINK,
  requestOllamaReply,
} from "../scripts/evals/ollama";
import { loadEvaluationCases, type Ai1EvaluationCase } from "../scripts/evals/datasets";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("local Ollama request adapter", () => {
  it("loads only the pinned system-instruction block", async () => {
    const prompt = await loadSystemPrompt("ai1");
    expect(prompt).toContain("You are Keel's bucket classifier.");
    expect(prompt).toContain("Return JSON only");
    expect(prompt).not.toContain("## Dummy example input");
  });

  it("posts JSON-mode requests only to the local Ollama API", async () => {
    const evaluationCases = (await loadEvaluationCases("ai1", "dev")) as Ai1EvaluationCase[];
    const evaluationCase = evaluationCases[0]!;
    const fetchStub = vi.fn().mockResolvedValue(
      Response.json({ message: { content: '{"stub":"model output"}' } }),
    );
    vi.stubGlobal("fetch", fetchStub);

    const reply = await requestOllamaReply(
      "example-local-model:tag",
      "ai1",
      evaluationCase,
      "Pinned system instructions",
    );

    expect(fetchStub).toHaveBeenCalledOnce();
    expect(fetchStub.mock.calls[0]?.[0]).toBe(`${OLLAMA_BASE_URL}/api/chat`);
    const request = JSON.parse(fetchStub.mock.calls[0]?.[1]?.body as string);
    expect(request).toMatchObject({
      model: "example-local-model:tag",
      format: "json",
      stream: false,
      think: OLLAMA_THINK,
      options: { temperature: 0.2, num_ctx: 32768, seed: OLLAMA_SEED },
      messages: [
        { role: "system", content: "Pinned system instructions" },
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
});
