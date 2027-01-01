import { readFile } from "node:fs/promises";
import { z } from "zod";

const bucketSchema = z.enum([
  "fits_preference",
  "quality_expensive",
  "diversifiers",
  "speculative_tail",
  "cash",
  "unclassified",
]);

const commonCaseSchema = z.object({
  caseId: z.string().min(1),
  datasetVersion: z.string().min(1),
  split: z.enum(["dev", "held_out"]),
});

export const ai1RowSchema = commonCaseSchema.extend({
  input: z
    .object({
      ticker: z.string().min(1),
      instrumentType: z.enum([
        "us_operating_company",
        "foreign_adr",
        "etf",
        "money_market_fund",
        "bond_fund",
        "other",
      ]),
      themes: z.array(z.string()),
      facts: z.array(
        z
          .object({
            factId: z.string().min(1),
            label: z.string().min(1),
            value: z.string(),
            asOf: z.iso.date(),
          })
          .strict(),
      ),
      allowedBuckets: z.array(bucketSchema).min(1),
      bucketDefinitions: z.record(bucketSchema, z.string()),
    })
    .strict(),
  label: z
    .object({
      expectedBucket: bucketSchema,
      acceptableBuckets: z.array(bucketSchema),
      needsReview: z.boolean(),
      minConfidence: z.number().min(0).max(1).nullable(),
      evidenceMustCiteSuppliedFacts: z.boolean(),
      rationale: z.string().min(1),
    })
    .strict(),
})
  .strict();

export const ai2RowSchema = commonCaseSchema.extend({
  input: z
    .object({
      snapshotId: z.string().min(1),
      asOf: z.iso.datetime(),
      provenance: z
        .object({
          source: z.enum(["real", "demo"]),
          datasetId: z.string().min(1),
          datasetVersion: z.string().min(1),
        })
        .strict(),
      profileVersion: z.number().int().positive(),
      facts: z.array(
        z
          .object({
            factId: z.string().min(1),
            label: z.string().min(1),
            value: z.number().finite(),
            unit: z.string().min(1),
          })
          .strict(),
      ),
      violations: z.array(z.record(z.string(), z.unknown())),
      drift: z.array(
        z
          .object({
            bucket: bucketSchema,
            totalPp: z.number().finite(),
            pricePp: z.number().finite(),
            tradePp: z.number().finite(),
            incomePp: z.number().finite(),
            reclassificationPp: z.number().finite(),
          })
          .strict(),
      ),
    })
    .strict(),
  label: z
    .object({
      requiredFactIds: z.array(z.string().min(1)),
      mustMentionViolation: z.boolean(),
      mustMentionStaleData: z.boolean(),
      forbidden: z.array(z.string().min(1)),
      numbersMustMatchFacts: z.boolean(),
    })
    .strict(),
})
  .strict();

export type EvaluationKind = "ai1" | "ai2";
export type Ai1EvaluationCase = z.infer<typeof ai1RowSchema>;
export type Ai2EvaluationCase = z.infer<typeof ai2RowSchema>;
export type EvaluationCase = Ai1EvaluationCase | Ai2EvaluationCase;
export type EvaluationSplit = "dev" | "held_out" | "all";

export interface DatasetSummary {
  kind: EvaluationKind;
  file: string;
  total: number;
  splits: Record<"dev" | "held_out", number>;
  datasetVersion: string;
}

// Frozen evaluation expectations. AI-1 has two datasets: the original v1
// labels and the v2 labels that add sector-evidence cases. AI-2 is on v2.
interface DatasetFileRule {
  filename: string;
  datasetVersion: string;
  total: number;
  splits: DatasetSummary["splits"];
}

const datasetRules: Record<EvaluationKind, DatasetFileRule[]> = {
  ai1: [
    {
      filename: "ai1-classification-v1.jsonl",
      datasetVersion: "ai1-labels-v1",
      total: 30,
      splits: { dev: 20, held_out: 10 },
    },
    {
      filename: "ai1-classification-v2.jsonl",
      datasetVersion: "ai1-labels-v2",
      total: 4,
      splits: { dev: 2, held_out: 2 },
    },
  ],
  ai2: [
    {
      filename: "ai2-explanation-v2.jsonl",
      datasetVersion: "ai2-labels-v2",
      total: 20,
      splits: { dev: 14, held_out: 6 },
    },
  ],
};

export function parseJsonlDataset(
  contents: string,
  kind: EvaluationKind,
  file = datasetRules[kind][0]!.filename,
): { cases: EvaluationCase[]; summary: DatasetSummary } {
  const rule = datasetRules[kind].find((entry) => entry.filename === file) ?? datasetRules[kind][0]!;
  const lines = contents.split(/\r?\n/);
  const cases: EvaluationCase[] = [];
  const errors: string[] = [];
  const caseIds = new Set<string>();
  const versions = new Set<string>();
  const splitCounts = { dev: 0, held_out: 0 };

  for (const [index, rawLine] of lines.entries()) {
    if (rawLine.trim() === "") {
      if (index === lines.length - 1) continue;
      errors.push(`${file}:${index + 1}: blank rows are not allowed`);
      continue;
    }

    let value: unknown;
    try {
      value = JSON.parse(rawLine);
    } catch {
      errors.push(`${file}:${index + 1}: malformed JSON`);
      continue;
    }

    const schema = kind === "ai1" ? ai1RowSchema : ai2RowSchema;
    const parsed = schema.safeParse(value);
    if (!parsed.success) {
      const detail = parsed.error.issues
        .map((issue) => `${issue.path.join(".") || "row"}: ${issue.message}`)
        .join("; ");
      errors.push(`${file}:${index + 1}: invalid row shape (${detail})`);
      continue;
    }

    const row = parsed.data as EvaluationCase;
    if (caseIds.has(row.caseId)) {
      errors.push(`${file}:${index + 1}: duplicate caseId ${row.caseId}`);
    }
    caseIds.add(row.caseId);
    versions.add(row.datasetVersion);
    splitCounts[row.split] += 1;

    if (kind === "ai1") {
      const ai1 = row as z.infer<typeof ai1RowSchema>;
      if (!ai1.input.allowedBuckets.includes(ai1.label.expectedBucket)) {
        errors.push(
          `${file}:${index + 1}: expectedBucket is not in input.allowedBuckets`,
        );
      }
      if (
        ai1.label.acceptableBuckets.some(
          (bucket) => !ai1.input.allowedBuckets.includes(bucket),
        )
      ) {
        errors.push(
          `${file}:${index + 1}: acceptableBuckets contains a disallowed bucket`,
        );
      }
    } else {
      const ai2 = row as z.infer<typeof ai2RowSchema>;
      const factIds = new Set(ai2.input.facts.map((fact) => fact.factId));
      if (ai2.label.requiredFactIds.some((factId) => !factIds.has(factId))) {
        errors.push(
          `${file}:${index + 1}: requiredFactIds references a missing input fact`,
        );
      }
    }

    cases.push(row);
  }

  if (versions.size !== 1) {
    errors.push(`${file}: expected one consistent datasetVersion`);
  }
  for (const version of versions) {
    if (version !== rule.datasetVersion) {
      errors.push(
        `${file}: expected datasetVersion ${rule.datasetVersion}, found ${version}`,
      );
    }
  }
  if (cases.length !== rule.total) {
    errors.push(`${file}: expected ${rule.total} cases, found ${cases.length}`);
  }
  for (const split of ["dev", "held_out"] as const) {
    if (splitCounts[split] !== rule.splits[split]) {
      errors.push(
        `${file}: expected ${rule.splits[split]} ${split} cases, found ${splitCounts[split]}`,
      );
    }
  }

  if (errors.length > 0) {
    throw new Error(errors.join("\n"));
  }

  return {
    cases,
    summary: {
      kind,
      file,
      total: cases.length,
      splits: splitCounts,
      datasetVersion: [...versions][0]!,
    },
  };
}

export async function loadEvaluationDatasets(
  root = process.cwd(),
): Promise<DatasetSummary[]> {
  const summaries: DatasetSummary[] = [];
  for (const kind of ["ai1", "ai2"] as const) {
    for (const rule of datasetRules[kind]) {
      const file = `${root}/evals/${rule.filename}`;
      const contents = await readFile(file, "utf8");
      summaries.push(parseJsonlDataset(contents, kind, rule.filename).summary);
    }
  }
  return summaries;
}

export async function loadEvaluationCases(
  kind: EvaluationKind,
  split: EvaluationSplit,
  root = process.cwd(),
): Promise<EvaluationCase[]> {
  const cases: EvaluationCase[] = [];
  for (const rule of datasetRules[kind]) {
    const file = `${root}/evals/${rule.filename}`;
    const contents = await readFile(file, "utf8");
    cases.push(...parseJsonlDataset(contents, kind, rule.filename).cases);
  }
  return split === "all" ? cases : cases.filter((row) => row.split === split);
}
