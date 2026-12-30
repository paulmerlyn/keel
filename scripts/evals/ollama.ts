import { readFile } from "node:fs/promises";
import { performance } from "node:perf_hooks";
import { z } from "zod";
import type { EvaluationCase, EvaluationKind } from "./datasets";
import {
  ai1OutputSchema,
  ai2OutputSchema,
  type ModelReply,
} from "./scoring";

const ollamaChatResponseSchema = z.object({
  message: z.object({ content: z.string() }),
});

const promptFiles: Record<EvaluationKind, string> = {
  ai1: "prompts/ai1-classify/v1.md",
  ai2: "prompts/ai2-explain-drift/v1.md",
};

const promptVersions: Record<EvaluationKind, string> = {
  ai1: "ai1/v1",
  ai2: "ai2/v1",
};

export const OLLAMA_BASE_URL = "http://localhost:11434";
export const CONTEXT_TOKENS = 32768;
export const OLLAMA_THINK = false;
export const OLLAMA_SEED = 42;
export const TEMPERATURES: Record<EvaluationKind, number> = {
  ai1: 0.2,
  ai2: 0.3,
};

export function outputJsonSchema(kind: EvaluationKind): Record<string, unknown> {
  const schema = kind === "ai1" ? ai1OutputSchema : ai2OutputSchema;
  return z.toJSONSchema(schema) as unknown as Record<string, unknown>;
}

export async function loadSystemPrompt(
  kind: EvaluationKind,
  root = process.cwd(),
): Promise<string> {
  const fileContents = await readFile(`${root}/${promptFiles[kind]}`, "utf8");
  const systemMatch = fileContents.match(
    /## System instructions to send to the model\s+```text\s*([\s\S]*?)```/,
  );
  const requiredOutputMatch = fileContents.match(
    /## Required output[\s\S]*?```json\s*([\s\S]*?)```/,
  );
  if (!systemMatch?.[1]) {
    throw new Error(`Pinned system instructions were not found in ${promptFiles[kind]}.`);
  }
  if (!requiredOutputMatch?.[1]) {
    throw new Error(`Pinned required-output example was not found in ${promptFiles[kind]}.`);
  }

  return [
    systemMatch[1].trim(),
    "Required output example:",
    requiredOutputMatch[1].trim(),
  ].join("\n\n");
}

export async function requestOllamaReply(
  model: string,
  kind: EvaluationKind,
  evaluationCase: EvaluationCase,
  systemPrompt: string,
): Promise<ModelReply> {
  const startedAt = performance.now();
  let response: Response;
  try {
    response = await fetch(`${OLLAMA_BASE_URL}/api/chat`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      signal: AbortSignal.timeout(10 * 60 * 1000),
      body: JSON.stringify({
        model,
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: JSON.stringify(evaluationCase.input) },
        ],
        format: outputJsonSchema(kind),
        stream: false,
        think: OLLAMA_THINK,
        options: {
          temperature: TEMPERATURES[kind],
          num_ctx: CONTEXT_TOKENS,
          seed: OLLAMA_SEED,
        },
      }),
    });
  } catch (error) {
    const reason = error instanceof Error ? error.message : "unknown network error";
    throw new Error(
      `Could not reach local Ollama at ${OLLAMA_BASE_URL} for ${evaluationCase.caseId}: ${reason}`,
    );
  }

  if (!response.ok) {
    throw new Error(
      `Local Ollama returned HTTP ${response.status} for ${evaluationCase.caseId}.`,
    );
  }

  const responseBody: unknown = await response.json();
  const parsed = ollamaChatResponseSchema.safeParse(responseBody);
  if (!parsed.success) {
    throw new Error(
      `Local Ollama returned an invalid chat response for ${evaluationCase.caseId}.`,
    );
  }

  return {
    caseId: evaluationCase.caseId,
    responseText: parsed.data.message.content,
    latencyMs: performance.now() - startedAt,
  };
}

export const promptVersionFor = (kind: EvaluationKind): string => promptVersions[kind];
