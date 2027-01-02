import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { openKeelDatabase } from "@/db/database";
import { loadSeedConfig } from "@/config/loader";
import { buildAi1Input, classifyWithAi1 } from "@/domain/conformity/ai1";
import { computeFacts, latestPrice } from "@/domain/fundamentals/facts";
import { readCachedFundamentals } from "@/domain/fundamentals/sec";
import { currentOverrides } from "@/domain/conformity/classification";

/**
 * Local-only AI-1 evaluation against Paul's own labels.
 *
 * Runs AI-1 over holdings Paul has labeled and reports agreement by bucket.
 * It changes no stored classification and writes nothing into the repo: the
 * report goes to a gitignored local path. Paul's labels are ground truth, and
 * a disagreement is a prompt, fact, or policy question, never an automatic
 * label change.
 */

export interface LocalEvalDisagreement {
  ticker: string;
  paulLabel: string;
  aiBucket: string | null;
  confidence: number | null;
  /** The supplied fact values the checker had available. */
  suppliedFacts: Array<{ factId: string; value: number | null; unit: string }>;
  reason: string | null;
}

/**
 * A rejected AI-1 output, kept so the failure can be inspected rather than
 * silently discarded. Local-only: this never leaves the gitignored report.
 */
export interface LocalEvalRejection {
  ticker: string;
  paulLabel: string;
  /** The model's bucket before rejection, when the output was schema-valid. */
  modelBucket: string | null;
  confidence: number | null;
  /** The exact numeric tokens that failed verification. */
  offendingTokens: string[];
  /** The evidence or rationale text containing them. */
  offendingTexts: string[];
  /** The supplied fact values the checker had available. */
  suppliedFacts: Array<{ factId: string; value: number | null; unit: string }>;
  reason: string | null;
}

export interface LocalEvalReport {
  generatedAt: string;
  model: string;
  promptVersion: string;
  /**
   * The dataset the evaluation ran against. The Holdings page only shows a
   * report whose dataset matches the active one, so a report can never be
   * displayed against the wrong portfolio.
   */
  datasetId: string;
  totalLabeled: number;
  evaluated: number;
  agreed: number;
  /** Agreement over every evaluated holding, including rejected outputs. */
  agreementPct: number;
  /** Agreement over valid, non-abstaining outputs only. */
  validAgreementPct: number;
  /** Counts by outcome, so a low score is not mistaken for a clean one. */
  outcomes: {
    agreed: number;
    wrongBucket: number;
    abstained: number;
    rejected: number;
    skipped: number;
  };
  /** Rejections grouped by reason, so the dominant failure is visible. */
  rejectionsByReason: Record<string, number>;
  byBucket: Record<string, { total: number; agreed: number }>;
  disagreements: LocalEvalDisagreement[];
  rejections: LocalEvalRejection[];
  skipped: Array<{ ticker: string; why: string }>;
}

export interface LocalEvalOptions {
  datasetId: string;
  root?: string;
  fetchImpl?: typeof fetch;
  now?: string;
  /**
   * Called once per holding so a long run can show progress. Sequential calls
   * only: this is visibility, not parallelism.
   */
  onProgress?: (progress: { done: number; total: number; ticker: string }) => void;
}

export async function runLocalAi1Evaluation(
  options: LocalEvalOptions,
): Promise<LocalEvalReport> {
  const root = options.root ?? process.cwd();
  const config = await loadSeedConfig(root);
  const database = await openKeelDatabase({ dataSource: "real" });
  const now = options.now ?? new Date().toISOString();

  try {
    const overrides = currentOverrides(database, options.datasetId);
    const report: LocalEvalReport = {
      generatedAt: now,
      model: config.ai.model.fast,
      promptVersion: "ai1/v3",
      datasetId: options.datasetId,
      totalLabeled: overrides.size,
      evaluated: 0,
      agreed: 0,
      agreementPct: 0,
      validAgreementPct: 0,
      outcomes: { agreed: 0, wrongBucket: 0, abstained: 0, rejected: 0, skipped: 0 },
      rejectionsByReason: {},
      byBucket: {},
      disagreements: [],
      rejections: [],
      skipped: [],
    };

    let position = 0;
    for (const [ticker, override] of overrides) {
      position += 1;
      options.onProgress?.({ done: position, total: overrides.size, ticker });
      const record = readCachedFundamentals(database, ticker);
      if (!record) {
        report.skipped.push({ ticker, why: "no cached fundamentals" });
        continue;
      }
      const price = latestPrice(database, options.datasetId, ticker);
      const facts = computeFacts(record, {
        priceUsdCents: price.priceUsdCents,
        priceDate: price.priceDate,
        stale: false,
      });
      const instrument = database.db
        .prepare("SELECT instrument_type FROM instruments WHERE ticker = ?")
        .get(ticker) as { instrument_type: string | null } | undefined;

      const input = buildAi1Input(
        ticker,
        instrument?.instrument_type ?? "other",
        [],
        facts,
        now.slice(0, 10),
      );
      const result = await classifyWithAi1(input, facts, {
        model: config.ai.model.fast,
        fitsPreferenceMaxPe: config.classification.fitsPreferenceMaxPe,
        autoAcceptConfidence: config.classification.autoAcceptConfidence,
        temperature: config.ai.temperature.classification ?? 0.2,
        contextTokens: config.ai.contextTokens.default,
        root,
        fetchImpl: options.fetchImpl,
      });

      report.evaluated += 1;
      const aiBucket = result.output?.bucket ?? null;
      const bucketStats = (report.byBucket[override.bucket] ??= { total: 0, agreed: 0 });
      bucketStats.total += 1;

      if (result.status === "invalid") {
        // A rejected output is not a classification. Record it separately so a
        // low agreement figure is not mistaken for a clean model score.
        report.outcomes.rejected += 1;
        const reasonKey = result.reason ?? "unknown";
        report.rejectionsByReason[reasonKey] = (report.rejectionsByReason[reasonKey] ?? 0) + 1;
        report.rejections.push({
          ticker,
          paulLabel: override.bucket,
          modelBucket: result.rejectedOutput?.bucket ?? null,
          confidence: result.rejectedOutput?.confidence ?? null,
          offendingTokens: result.offendingTokens,
          offendingTexts: result.offendingTexts,
          suppliedFacts: facts.map((fact) => ({
            factId: fact.factId,
            value: fact.value,
            unit: fact.unit,
          })),
          reason: result.reason,
        });
        continue;
      }

      if (aiBucket === "unclassified" || aiBucket === null) {
        report.outcomes.abstained += 1;
        report.disagreements.push({
          ticker,
          paulLabel: override.bucket,
          aiBucket,
          confidence: result.output?.confidence ?? null,
          suppliedFacts: facts.map((fact) => ({
            factId: fact.factId,
            value: fact.value,
            unit: fact.unit,
          })),
          reason: result.reason,
        });
        continue;
      }

      if (aiBucket === override.bucket) {
        report.agreed += 1;
        report.outcomes.agreed += 1;
        bucketStats.agreed += 1;
      } else {
        report.outcomes.wrongBucket += 1;
        report.disagreements.push({
          ticker,
          paulLabel: override.bucket,
          aiBucket,
          confidence: result.output?.confidence ?? null,
          suppliedFacts: facts.map((fact) => ({
            factId: fact.factId,
            value: fact.value,
            unit: fact.unit,
          })),
          reason: result.reason,
        });
      }
    }

    report.outcomes.skipped = report.skipped.length;
    report.agreementPct =
      report.evaluated > 0 ? Math.round((report.agreed / report.evaluated) * 1000) / 10 : 0;
    // Agreement among valid, non-abstaining outputs, reported alongside the
    // overall figure rather than replacing it.
    const validOutputs = report.outcomes.agreed + report.outcomes.wrongBucket;
    report.validAgreementPct =
      validOutputs > 0 ? Math.round((report.agreed / validOutputs) * 1000) / 10 : 0;
    return report;
  } finally {
    database.close();
  }
}

/**
 * Write the report to a gitignored local path. Never into the repo's tracked
 * files, fixtures, or committed reports.
 */
export async function writeLocalEvalReport(
  report: LocalEvalReport,
  root = process.cwd(),
): Promise<string> {
  const directory = path.join(root, "eval-local");
  await mkdir(directory, { recursive: true });
  const filePath = path.join(
    directory,
    `ai1-local-${report.generatedAt.replace(/[:.]/g, "-")}.json`,
  );
  await writeFile(filePath, JSON.stringify(report, null, 2), "utf8");
  return filePath;
}
