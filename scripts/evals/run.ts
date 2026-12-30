import { loadEvaluationDatasets } from "./datasets";
import { parseLiveRunArguments, runLiveEvaluation } from "./live-run";

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  try {
    if (args.includes("--dry-run")) {
      if (args.length !== 1) {
        console.error("Usage: npm run eval:dry-run -- --dry-run");
        process.exitCode = 2;
        return;
      }
      const summaries = await loadEvaluationDatasets();
      console.log("Evaluation datasets validated (dry run; no model calls). ");
      for (const summary of summaries) {
        console.log(
          `${summary.kind.toUpperCase()}: ${summary.total} cases ` +
            `(dev ${summary.splits.dev}, held_out ${summary.splits.held_out}; ` +
            `${summary.datasetVersion})`,
        );
      }
      return;
    }

    const options = parseLiveRunArguments(args);
    console.log(
      `Running local Ollama evaluation for model ${options.model} (${options.split}).`,
    );
    const { report, files } = await runLiveEvaluation(options);
    console.log(`Run ${report.runId} complete.`);
    for (const suite of report.suites) {
      console.log(
        `${suite.kind.toUpperCase()}: ${suite.score.totalCases} cases; ` +
          `median ${suite.score.latency.medianMs?.toFixed(1) ?? "n/a"} ms; ` +
          `total ${suite.score.latency.totalMs.toFixed(1)} ms`,
      );
    }
    console.log(`JSON report: ${files.jsonPath}`);
    console.log(`Markdown report: ${files.markdownPath}`);
  } catch (error) {
    console.error(
      error instanceof Error ? error.message : "Evaluation run failed.",
    );
    process.exitCode = 1;
  }
}

void main();
