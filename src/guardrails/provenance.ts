import { z } from "zod";

export const provenanceSchema = z
  .object({
    source: z.enum(["real", "demo"], {
      error: "Provenance source must be real or demo.",
    }),
    datasetId: z.string().trim().min(1, "Dataset ID is required."),
    datasetVersion: z.string().trim().min(1, "Dataset version is required."),
  })
  .strict();

export type DatasetProvenance = z.infer<typeof provenanceSchema>;

export class ProvenanceValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ProvenanceValidationError";
  }
}

export function parseProvenance(value: unknown): DatasetProvenance {
  const result = provenanceSchema.safeParse(value);
  if (!result.success) {
    throw new ProvenanceValidationError(
      result.error.issues.map((issue) => issue.message).join(" "),
    );
  }
  return result.data;
}
