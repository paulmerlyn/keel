import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import type { EvaluationSplit } from "./datasets";
import type { Ai1ScoreReport, Ai2ScoreReport } from "./scoring";

export interface OllamaRunReport {
  runId: string;
  startedAt: string;
  completedAt: string;
  model: string;
  split: EvaluationSplit;
  ollamaBaseUrl: string;
  settings: {
    contextTokens: number;
    think: boolean;
    seed: number;
    structuredOutput: boolean;
    promptVersions: { ai1: string; ai2: string };
    temperatures: { ai1: number; ai2: number };
  };
  suites: Array<
    | { kind: "ai1"; datasetVersion: string; score: Ai1ScoreReport }
    | { kind: "ai2"; datasetVersion: string; score: Ai2ScoreReport }
  >;
}

function safeFilenamePart(value: string): string {
  return value.replace(/[^a-zA-Z0-9._-]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 80) || "unnamed";
}

export function reportFilename(report: OllamaRunReport): string {
  const datasetVersions = report.suites
    .map((suite) => `${suite.kind}-${suite.datasetVersion}`)
    .join("_");
  const timestamp = report.completedAt.replace(/[:.]/g, "-");
  return `ollama-${safeFilenamePart(report.model)}-${report.split}-${safeFilenamePart(datasetVersions)}-${timestamp}`;
}

export function renderMarkdownReport(report: OllamaRunReport): string {
  const sections = report.suites.map((suite) => {
    const score = suite.score;
    return [
      `## ${suite.kind.toUpperCase()} — ${suite.datasetVersion}`,
      "",
      `- Cases: ${score.totalCases}`,
      `- Total latency: ${score.latency.totalMs.toFixed(1)} ms`,
      `- Median per-case latency: ${score.latency.medianMs?.toFixed(1) ?? "n/a"} ms`,
      "",
      "```json",
      JSON.stringify(score.metrics, null, 2),
      "```",
    ].join("\n");
  });

  return [
    "# Keel local Ollama evaluation run",
    "",
    `- Run ID: ${report.runId}`,
    `- Model: ${report.model}`,
    `- Split: ${report.split}`,
    `- Ollama: ${report.ollamaBaseUrl}`,
    `- Started: ${report.startedAt}`,
    `- Completed: ${report.completedAt}`,
    `- Context tokens: ${report.settings.contextTokens}`,
    `- Thinking: ${report.settings.think ? "enabled" : "disabled"}`,
    `- Seed: ${report.settings.seed}`,
    `- Structured output schema enforcement: ${report.settings.structuredOutput ? "enabled" : "disabled"}`,
    `- AI-1 prompt / temperature: ${report.settings.promptVersions.ai1} / ${report.settings.temperatures.ai1}`,
    `- AI-2 prompt / temperature: ${report.settings.promptVersions.ai2} / ${report.settings.temperatures.ai2}`,
    "",
    "This report contains synthetic evaluation cases only. Scores are measurements, not model-selection decisions.",
    "",
    sections.join("\n\n"),
    "",
  ].join("\n");
}

export async function writeRunReports(
  report: OllamaRunReport,
  root = process.cwd(),
): Promise<{ jsonPath: string; markdownPath: string }> {
  const directory = path.join(root, "eval-runs");
  const base = reportFilename(report);
  const jsonPath = path.join(directory, `${base}.json`);
  const markdownPath = path.join(directory, `${base}.md`);
  await mkdir(directory, { recursive: true });
  await Promise.all([
    writeFile(jsonPath, `${JSON.stringify(report, null, 2)}\n`, { flag: "wx" }),
    writeFile(markdownPath, renderMarkdownReport(report), { flag: "wx" }),
  ]);
  return { jsonPath, markdownPath };
}
