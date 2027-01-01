import { readdir, readFile } from "node:fs/promises";
import path from "node:path";

/**
 * Local-only AI-1 eval inspection.
 *
 * Reads the most recent local eval report so the Holdings page can show Paul's
 * label beside AI-1's answer, including rejected outputs. The report lives in
 * the gitignored `eval-local/` directory and never leaves the local machine.
 *
 * Inspection is gated: it is only read when the deployment is local AND the
 * data source is real. A demo or non-local deployment gets no inspection data
 * even when a report file exists, so real eval details can never be rendered
 * into a demo or shared page.
 *
 * A disagreement is inspection material for Paul's judgment, never an
 * instruction to change his label.
 */

export interface EvalInspectionEntry {
  ticker: string;
  paulLabel: string;
  /** The model's bucket, or null when the output was rejected or abstained. */
  aiBucket: string | null;
  confidence: number | null;
  /** "agreed" | "wrong_bucket" | "abstained" | "rejected" */
  outcome: string;
  /** The exact numeric tokens that failed verification, when rejected. */
  offendingTokens: string[];
  /** The evidence or rationale text containing them. */
  offendingTexts: string[];
  /** The supplied fact values the checker had available. */
  suppliedFacts: Array<{ factId: string; value: number | null; unit: string }>;
  reason: string | null;
}

export interface EvalInspection {
  generatedAt: string;
  model: string;
  datasetId: string;
  entries: EvalInspectionEntry[];
}

/** The deployment facts that decide whether inspection may be read at all. */
export interface InspectionGate {
  deployment: "local" | "non_local";
  dataSource: "real" | "demo";
  /** The dataset the page is showing. Only a matching report is displayed. */
  datasetId: string;
}

interface RawReport {
  generatedAt?: string;
  model?: string;
  /** Absent in reports written before dataset IDs were recorded. */
  datasetId?: string;
  disagreements?: Array<{
    ticker: string;
    paulLabel: string;
    aiBucket: string | null;
    confidence: number | null;
    suppliedFacts?: Array<{ factId: string; value: number | null; unit: string }>;
    reason: string | null;
  }>;
  rejections?: Array<{
    ticker: string;
    paulLabel: string;
    modelBucket: string | null;
    confidence: number | null;
    offendingTokens: string[];
    offendingTexts: string[];
    suppliedFacts?: Array<{ factId: string; value: number | null; unit: string }>;
    reason: string | null;
  }>;
}

/**
 * True only for a local deployment serving real data. Everything else fails
 * closed: no inspection data is read or displayed.
 */
export function inspectionAllowed(gate: InspectionGate): boolean {
  return gate.deployment === "local" && gate.dataSource === "real";
}

/**
 * Read the most recent local eval report for the active dataset, or null when
 * none exists, when inspection is not allowed, or when the report belongs to a
 * different dataset. Never throws: a missing or unreadable report simply means
 * no inspection data.
 */
export async function readLatestEvalInspection(
  gate: InspectionGate,
  root = process.cwd(),
): Promise<EvalInspection | null> {
  if (!inspectionAllowed(gate)) return null;

  const directory = path.join(root, "eval-local");
  let files: string[];
  try {
    files = (await readdir(directory)).filter((name) => name.endsWith(".json")).sort();
  } catch {
    return null;
  }
  if (files.length === 0) return null;

  // Newest first, so a report for another dataset does not hide a matching one.
  for (const name of [...files].reverse()) {
    let report: RawReport;
    try {
      report = JSON.parse(await readFile(path.join(directory, name), "utf8")) as RawReport;
    } catch {
      continue;
    }

    // A report written before dataset IDs were recorded cannot be attributed to
    // the active dataset, so it is skipped rather than shown against the wrong
    // portfolio.
    if (typeof report.datasetId !== "string" || report.datasetId !== gate.datasetId) {
      continue;
    }

    return toInspection(report);
  }

  return null;
}

function toInspection(report: RawReport): EvalInspection {
  const entries: EvalInspectionEntry[] = [];

  for (const rejection of report.rejections ?? []) {
    entries.push({
      ticker: rejection.ticker,
      paulLabel: rejection.paulLabel,
      aiBucket: rejection.modelBucket,
      confidence: rejection.confidence,
      outcome: "rejected",
      offendingTokens: rejection.offendingTokens ?? [],
      offendingTexts: rejection.offendingTexts ?? [],
      suppliedFacts: rejection.suppliedFacts ?? [],
      reason: rejection.reason,
    });
  }
  for (const disagreement of report.disagreements ?? []) {
    entries.push({
      ticker: disagreement.ticker,
      paulLabel: disagreement.paulLabel,
      aiBucket: disagreement.aiBucket,
      confidence: disagreement.confidence,
      outcome: disagreement.aiBucket === null ? "abstained" : "wrong_bucket",
      offendingTokens: [],
      offendingTexts: [],
      suppliedFacts: disagreement.suppliedFacts ?? [],
      reason: disagreement.reason,
    });
  }

  return {
    generatedAt: report.generatedAt ?? "",
    model: report.model ?? "",
    datasetId: report.datasetId ?? "",
    entries,
  };
}
