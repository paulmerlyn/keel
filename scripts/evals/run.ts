import { loadEvaluationDatasets } from "./datasets";

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const dryRun = args.includes("--dry-run");
  const unknownArguments = args.filter((argument) => argument !== "--dry-run");

  if (unknownArguments.length > 0 || !dryRun) {
    console.error("Usage: npm run eval:dry-run -- --dry-run");
    process.exitCode = 2;
    return;
  }

  try {
    const summaries = await loadEvaluationDatasets();
    console.log("Evaluation datasets validated (dry run; no model calls). ");
    for (const summary of summaries) {
      console.log(
        `${summary.kind.toUpperCase()}: ${summary.total} cases ` +
          `(dev ${summary.splits.dev}, held_out ${summary.splits.held_out}; ` +
          `${summary.datasetVersion})`,
      );
    }
  } catch (error) {
    console.error(
      error instanceof Error ? error.message : "Evaluation dataset validation failed.",
    );
    process.exitCode = 1;
  }
}

void main();
