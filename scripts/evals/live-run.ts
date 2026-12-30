import { randomUUID } from "node:crypto";
import {
  loadEvaluationCases,
  type Ai1EvaluationCase,
  type Ai2EvaluationCase,
  type EvaluationKind,
  type EvaluationSplit,
} from "./datasets";
import {
  CONTEXT_TOKENS,
  loadSystemPrompt,
  OLLAMA_BASE_URL,
  OLLAMA_SEED,
  OLLAMA_THINK,
  promptVersionFor,
  requestOllamaReply,
  TEMPERATURES,
} from "./ollama";
import { writeRunReports, type OllamaRunReport } from "./reports";
import { scoreAi1, scoreAi2 } from "./scoring";

export interface LiveRunOptions {
  model: string;
  split: EvaluationSplit;
}

export async function runLiveEvaluation(
  { model, split }: LiveRunOptions,
  root = process.cwd(),
): Promise<{ report: OllamaRunReport; files: { jsonPath: string; markdownPath: string } }> {
  const startedAt = new Date().toISOString();
  const suites: OllamaRunReport["suites"] = [];

  for (const kind of ["ai1", "ai2"] as const satisfies readonly EvaluationKind[]) {
    const cases = await loadEvaluationCases(kind, split, root);
    const systemPrompt = await loadSystemPrompt(kind, root);
    const replies = [];
    for (const evaluationCase of cases) {
      replies.push(
        await requestOllamaReply(model, kind, evaluationCase, systemPrompt),
      );
    }

    if (kind === "ai1") {
      const ai1Cases = cases as Ai1EvaluationCase[];
      suites.push({
        kind,
        datasetVersion: ai1Cases[0]!.datasetVersion,
        score: scoreAi1(ai1Cases, replies),
      });
    } else {
      const ai2Cases = cases as Ai2EvaluationCase[];
      suites.push({
        kind,
        datasetVersion: ai2Cases[0]!.datasetVersion,
        score: scoreAi2(ai2Cases, replies),
      });
    }
  }

  const report: OllamaRunReport = {
    runId: randomUUID(),
    startedAt,
    completedAt: new Date().toISOString(),
    model,
    split,
    ollamaBaseUrl: OLLAMA_BASE_URL,
    settings: {
      contextTokens: CONTEXT_TOKENS,
      think: OLLAMA_THINK,
      seed: OLLAMA_SEED,
      structuredOutput: true,
      promptVersions: {
        ai1: promptVersionFor("ai1"),
        ai2: promptVersionFor("ai2"),
      },
      temperatures: { ...TEMPERATURES },
    },
    suites,
  };
  const files = await writeRunReports(report, root);
  return { report, files };
}

export function parseLiveRunArguments(args: string[]): LiveRunOptions {
  let model: string | undefined;
  let split: EvaluationSplit | undefined;

  for (let index = 0; index < args.length; index += 1) {
    const argument = args[index];
    const value = args[index + 1];
    if ((argument !== "--model" && argument !== "--split") || !value || value.startsWith("--")) {
      throw new Error("Usage: npm run eval:run -- --model <ollama-tag> --split <dev|held_out|all>");
    }
    if (argument === "--model") {
      if (model) throw new Error("Specify --model only once.");
      model = value;
    } else {
      if (split) throw new Error("Specify --split only once.");
      if (value !== "dev" && value !== "held_out" && value !== "all") {
        throw new Error("--split must be dev, held_out, or all.");
      }
      split = value;
    }
    index += 1;
  }

  if (!model || !split) {
    throw new Error("Usage: npm run eval:run -- --model <ollama-tag> --split <dev|held_out|all>");
  }
  return { model, split };
}

