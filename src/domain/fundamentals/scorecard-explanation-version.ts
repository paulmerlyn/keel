import type { StoredScorecardExplanation } from "./scorecard-store";

export function explanationMatchesModelAndPrompt(
  explanation: StoredScorecardExplanation | null,
  model: string,
  promptVersion: string,
): boolean {
  return (
    explanation?.source === "ai" &&
    explanation.model === model &&
    explanation.promptVersion === promptVersion
  );
}
