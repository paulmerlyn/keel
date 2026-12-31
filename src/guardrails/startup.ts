import type { KeelEnvironment } from "@/config/environment";
import {
  parseProvenance,
  type DatasetProvenance,
} from "./provenance";

export class StartupGuardrailError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "StartupGuardrailError";
  }
}

export function assertStartupSafe(
  environment: KeelEnvironment,
  provenanceValue: unknown,
): DatasetProvenance {
  let provenance: DatasetProvenance;
  try {
    provenance = parseProvenance(provenanceValue);
  } catch {
    throw new StartupGuardrailError(
      "Keel refused to start because dataset provenance is missing or ambiguous.",
    );
  }

  if (
    environment.KEEL_DEPLOYMENT === "non_local" &&
    (environment.KEEL_DATA_SOURCE !== "demo" || provenance.source !== "demo")
  ) {
    throw new StartupGuardrailError(
      "Keel refused to start because a non-local deployment has non-demo dataset provenance.",
    );
  }

  return provenance;
}
