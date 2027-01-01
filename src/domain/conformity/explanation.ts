import { readFile } from "node:fs/promises";
import { z } from "zod";
import type { SnapshotRecord } from "./snapshot";

/**
 * AI-2 conformity explanation.
 *
 * Deterministic code computes every number. The model only supplies wording.
 * A number checker verifies every number in the text against the supplied
 * facts before display; unverified text is rejected and replaced by template
 * text, never repaired. If Ollama is unavailable, the template text is used
 * with a plain-English reason and a fix hint.
 */

export const AI2_PROMPT_VERSION = "ai2/v2";
export const AI2_PROMPT_FILE = "prompts/ai2-explain-drift/v2.md";
export const OLLAMA_BASE_URL = "http://localhost:11434";

export interface ExplanationFact {
  factId: string;
  label: string;
  value: number;
  unit: "score" | "pct" | "pp" | "usd_cents" | "count" | "days" | "ratio";
}

export interface Explanation {
  text: string;
  source: "ai" | "template";
  model: string | null;
  promptVersion: string | null;
  numbersVerified: boolean;
}

export interface ExplanationResult {
  explanation: Explanation;
  aiStatus: "available" | "unavailable" | "not_requested" | "degraded";
  aiUnavailableReason: string | null;
  fixHint: string | null;
}

const ai2OutputSchema = z
  .object({
    text: z.string().min(1).max(2000),
    citedFactIds: z.array(z.string()).min(1),
    numbersUsed: z.array(
      z
        .object({
          factId: z.string(),
          value: z.number().finite(),
          unit: z.enum(["score", "pct", "pp", "usd_cents", "count", "days", "ratio"]),
        })
        .strict(),
    ),
  })
  .strict();

export function buildFacts(snapshot: SnapshotRecord): ExplanationFact[] {
  const facts: ExplanationFact[] = [
    { factId: "score", label: "Conformity score", value: snapshot.score, unit: "score" },
    {
      factId: "total_value",
      label: "Total portfolio value",
      value: snapshot.totalValueUsdCents,
      unit: "usd_cents",
    },
  ];
  for (const bucket of snapshot.buckets) {
    facts.push({
      factId: `weight_${bucket.bucket}`,
      label: `${bucket.bucket.replace(/_/g, " ")} weight`,
      value: bucket.weightPct,
      unit: "pct",
    });
    facts.push({
      factId: `target_${bucket.bucket}`,
      label: `${bucket.bucket.replace(/_/g, " ")} target`,
      value: bucket.targetPct,
      unit: "pct",
    });
    if (bucket.headroomPp !== undefined) {
      facts.push({
        factId: `headroom_${bucket.bucket}`,
        label: `${bucket.bucket.replace(/_/g, " ")} headroom`,
        value: bucket.headroomPp,
        unit: "pp",
      });
    }
  }
  for (const violation of snapshot.violations) {
    facts.push({
      factId: `distance_${violation.rule}`,
      label: `${violation.rule.replace(/_/g, " ")} distance`,
      value: violation.distancePp,
      unit: "pp",
    });
    facts.push({
      factId: `points_${violation.rule}`,
      label: `${violation.rule.replace(/_/g, " ")} points lost`,
      value: violation.pointsLost,
      unit: "score",
    });
  }
  return facts;
}

/** Extract numeric tokens from text, mirroring the eval runner's checker. */
export function textNumbers(text: string): number[] {
  const matches = [...text.matchAll(/[$€£]?\s*-?\d[\d,]*(?:\.\d+)?%?/g)];
  return matches
    .map((match) => Number(match[0].replace(/[$€£,%\s]/g, "")))
    .filter((value) => Number.isFinite(value));
}

/**
 * Verify every number in the text matches a supplied fact, allowing normal
 * display formatting (for example cents shown as dollars).
 */
export function numbersVerified(text: string, facts: ExplanationFact[]): boolean {
  const allowed = new Set<number>();
  for (const fact of facts) {
    allowed.add(fact.value);
    if (fact.unit === "usd_cents") {
      allowed.add(fact.value / 100);
    }
  }
  for (const number of textNumbers(text)) {
    const matches = [...allowed].some(
      (candidate) => Math.abs(candidate - number) < 0.005,
    );
    if (!matches) return false;
  }
  return true;
}

export function templateExplanation(snapshot: SnapshotRecord): string {
  const parts: string[] = [`Score ${snapshot.score.toFixed(1)}.`];
  for (const violation of snapshot.violations) {
    parts.push(violation.message);
  }
  if (snapshot.violations.length === 0) {
    parts.push("Every evaluated rule is within its band or cap.");
  }
  for (const skipped of snapshot.skippedRules) {
    parts.push(skipped.reason);
  }
  return parts.join(" ");
}

async function loadSystemPrompt(root: string): Promise<string> {
  const fileContents = await readFile(`${root}/${AI2_PROMPT_FILE}`, "utf8");
  const systemMatch = fileContents.match(
    /## System instructions to send to the model\s+```text\s*([\s\S]*?)```/,
  );
  const requiredOutputMatch = fileContents.match(
    /## Required output[\s\S]*?```json\s*([\s\S]*?)```/,
  );
  if (!systemMatch?.[1] || !requiredOutputMatch?.[1]) {
    throw new Error("AI-2 prompt is missing its pinned instructions.");
  }
  return [
    systemMatch[1].trim(),
    "Required output example:",
    requiredOutputMatch[1].trim(),
  ].join("\n\n");
}

export interface ExplainOptions {
  model: string;
  root?: string;
  fetchImpl?: typeof fetch;
}

export async function explainSnapshot(
  snapshot: SnapshotRecord,
  options: ExplainOptions,
): Promise<ExplanationResult> {
  const root = options.root ?? process.cwd();
  const facts = buildFacts(snapshot);
  const template = templateExplanation(snapshot);

  const unavailable = (reason: string, fixHint: string): ExplanationResult => ({
    explanation: {
      text: template,
      source: "template",
      model: null,
      promptVersion: null,
      numbersVerified: true,
    },
    aiStatus: "unavailable",
    aiUnavailableReason: reason,
    fixHint,
  });

  let systemPrompt: string;
  try {
    systemPrompt = await loadSystemPrompt(root);
  } catch {
    return unavailable(
      "The AI-2 prompt could not be loaded.",
      "Check that prompts/ai2-explain-drift/v2.md exists.",
    );
  }

  const fetchImpl = options.fetchImpl ?? fetch;
  let response: Response;
  try {
    response = await fetchImpl(`${OLLAMA_BASE_URL}/api/chat`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      signal: AbortSignal.timeout(60_000),
      body: JSON.stringify({
        model: options.model,
        messages: [
          { role: "system", content: systemPrompt },
          {
            role: "user",
            content: JSON.stringify({
              snapshotId: snapshot.snapshotId,
              asOf: snapshot.asOfAt,
              provenance: snapshot.provenance,
              profileVersion: snapshot.profileVersion,
              facts,
              violations: snapshot.violations.map((violation) => ({
                rule: violation.rule,
                positions: violation.positions,
                distancePp: violation.distancePp,
                pointsLost: violation.pointsLost,
              })),
              drift: snapshot.drift,
            }),
          },
        ],
        format: z.toJSONSchema(ai2OutputSchema) as unknown as Record<string, unknown>,
        stream: false,
        think: false,
        options: { temperature: 0.3, num_ctx: 32768, seed: 42 },
      }),
    });
  } catch {
    return unavailable(
      "Ollama is not running, so the explanation could not be generated.",
      "Start Ollama, then reload the dashboard.",
    );
  }

  if (!response.ok) {
    return unavailable(
      `Ollama returned HTTP ${response.status}.`,
      "Check that Ollama is running and the configured model is installed.",
    );
  }

  let content: string;
  try {
    const body = (await response.json()) as { message?: { content?: string } };
    content = body.message?.content ?? "";
  } catch {
    return unavailable(
      "Ollama returned an unreadable response.",
      "Check that Ollama is running and the configured model is installed.",
    );
  }

  let parsedOutput: z.infer<typeof ai2OutputSchema>;
  try {
    parsedOutput = ai2OutputSchema.parse(JSON.parse(content));
  } catch {
    return {
      explanation: {
        text: template,
        source: "template",
        model: null,
        promptVersion: null,
        numbersVerified: true,
      },
      aiStatus: "degraded",
      aiUnavailableReason: "The model returned output that did not match the required shape.",
      fixHint: "The deterministic explanation is shown instead.",
    };
  }

  const factIds = new Set(facts.map((fact) => fact.factId));
  const citedValid = [...parsedOutput.citedFactIds, ...parsedOutput.numbersUsed.map((n) => n.factId)]
    .every((id) => factIds.has(id));
  const verified = citedValid && numbersVerified(parsedOutput.text, facts);

  if (!verified) {
    return {
      explanation: {
        text: template,
        source: "template",
        model: null,
        promptVersion: null,
        numbersVerified: true,
      },
      aiStatus: "degraded",
      aiUnavailableReason:
        "The model's explanation contained a number that did not match the computed facts, so it was replaced.",
      fixHint: "The deterministic explanation is shown instead.",
    };
  }

  return {
    explanation: {
      text: parsedOutput.text,
      source: "ai",
      model: options.model,
      promptVersion: AI2_PROMPT_VERSION,
      numbersVerified: true,
    },
    aiStatus: "available",
    aiUnavailableReason: null,
    fixHint: null,
  };
}
