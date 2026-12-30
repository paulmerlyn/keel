import type { KeelEnvironment } from "@/config/environment";

export function isSafeDeployment(environment: KeelEnvironment): boolean {
  return !(
    environment.KEEL_DEPLOYMENT === "non_local" &&
    environment.KEEL_DATA_SOURCE === "real"
  );
}
