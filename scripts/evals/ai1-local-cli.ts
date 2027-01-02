import { runLocalAi1Evaluation, writeLocalEvalReport } from "./ai1-local";

/**
 * The progress line shown while a local eval runs. A carriage return rewrites
 * the same line, so a long run shows motion without flooding the terminal.
 */
export function progressLine(done: number, total: number): string {
  return `\rClassifying ${done} of ${total}…`;
}

/**
 * Local-only AI-1 evaluation against Paul's labels.
 *
 * Usage: npm run eval:ai1-local -- --dataset <datasetId>
 *
 * Writes the report to a gitignored local path and changes no stored
 * classification. Never run against a non-local deployment.
 */
async function main(): Promise<void> {
  const args = process.argv.slice(2);
  let datasetId: string | undefined;
  for (let index = 0; index < args.length; index += 1) {
    if (args[index] === "--dataset") datasetId = args[index + 1];
  }
  if (!datasetId) {
    console.error("Usage: npm run eval:ai1-local -- --dataset <datasetId>");
    process.exitCode = 2;
    return;
  }

  const report = await runLocalAi1Evaluation({
    datasetId,
    onProgress: ({ done, total }) => {
      process.stdout.write(progressLine(done, total));
    },
  });
  // End the progress line before the summary prints.
  process.stdout.write("\n");
  const filePath = await writeLocalEvalReport(report);
  console.log(
    `AI-1 local evaluation: ${report.agreed} of ${report.evaluated} agreed ` +
      `(${report.agreementPct}%) against ${report.totalLabeled} labels.`,
  );
  console.log(
    `  Agreement among valid non-abstaining outputs: ${report.validAgreementPct}%`,
  );
  console.log(
    `  Outcomes: ${report.outcomes.agreed} agreed, ${report.outcomes.wrongBucket} wrong bucket, ` +
      `${report.outcomes.abstained} abstained, ${report.outcomes.rejected} rejected, ` +
      `${report.outcomes.skipped} skipped.`,
  );
  for (const [reason, count] of Object.entries(report.rejectionsByReason)) {
    console.log(`  Rejected (${reason}): ${count}`);
  }
  for (const [bucket, stats] of Object.entries(report.byBucket)) {
    console.log(`  ${bucket}: ${stats.agreed} of ${stats.total}`);
  }
  if (report.disagreements.length > 0) {
    console.log("Disagreements for Paul's judgment:");
    for (const disagreement of report.disagreements) {
      console.log(
        `  ${disagreement.ticker}: Paul ${disagreement.paulLabel}, AI-1 ${disagreement.aiBucket ?? "none"}`,
      );
    }
  }
  if (report.rejections.length > 0) {
    console.log("Rejected outputs (inspect in the report):");
    for (const rejection of report.rejections) {
      console.log(
        `  ${rejection.ticker}: Paul ${rejection.paulLabel}, model said ` +
          `${rejection.modelBucket ?? "none"}; offending tokens: ` +
          `${rejection.offendingTokens.join(", ") || "none"}`,
      );
    }
  }
  console.log(`Report written to ${filePath} (gitignored).`);
}

void main();
