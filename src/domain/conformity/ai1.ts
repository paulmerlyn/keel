import { readFile } from "node:fs/promises";
import { z } from "zod";
import type { ComputedFact } from "@/domain/fundamentals/facts";
import type { BucketId } from "./engine";
import {
  checkEvidenceNumbers,
  type NumberCheckPolicy,
  type NumberCheckResult,
} from "./number-check";

/**
 * AI-1 classification gateway.
 *
 * Deterministic code computes every fact. The model only labels a bucket and
 * cites the facts it used. Output is validated against the AI-1 contract:
 * schema, bucket enum, every cited fact ID exists, and no number appears in
 * evidence text that was not supplied. Invalid output is rejected, regenerated
 * once, then queued for review with the failure recorded.
 */

export const AI1_PROMPT_VERSION = "ai1/v3";
export const AI1_PROMPT_FILE = "prompts/ai1-classify/v3.md";
export const OLLAMA_BASE_URL = "http://localhost:11434";

const bucketValues = [
  "fits_preference",
  "quality_expensive",
  "diversifiers",
  "speculative_tail",
  "cash",
  "unclassified",
] as const;

const evidenceSchema = z
  .object({
    claim: z.string().min(1).max(500),
    factIds: z.array(z.string()).min(1),
  })
  .strict();

export const ai1OutputSchema = z
  .object({
    bucket: z.enum(bucketValues),
    confidence: z.number().min(0).max(1),
    evidence: z.array(evidenceSchema).min(1),
    counterEvidence: z.array(evidenceSchema),
    needsReview: z.boolean(),
    rationale: z.string().min(1).max(1000),
  })
  .strict();

export type Ai1Output = z.infer<typeof ai1OutputSchema>;

export interface Ai1Input {
  ticker: string;
  instrumentType: string;
  themes: string[];
  facts: Array<{
    factId: string;
    label: string;
    value: string;
    asOf: string;
  }>;
  allowedBuckets: BucketId[];
  bucketDefinitions: Record<string, string>;
}

export interface Ai1Result {
  status: "ok" | "unavailable" | "invalid";
  output: Ai1Output | null;
  /** Plain-English reason when the call did not produce usable output. */
  reason: string | null;
  fixHint: string | null;
  model: string | null;
  promptVersion: string | null;
  /** Fact IDs the model cited, for the audit trail. */
  citedFactIds: string[];
  /** True when the evidence text passed the number check. */
  numbersVerified: boolean;
  /** True when every cited fact ID exists in the supplied fact set. */
  factIdsVerified: boolean;
  /**
   * The schema-valid output that was rejected, kept so a rejected result can
   * be inspected rather than silently discarded. Null when the output never
   * parsed as schema-valid.
   */
  rejectedOutput: Ai1Output | null;
  /** The exact numeric tokens that failed verification, if any. */
  offendingTokens: string[];
  /** The evidence or rationale text containing each offending token. */
  offendingTexts: string[];
}

const BUCKET_DEFINITIONS: Record<string, string> = {
  fits_preference: "Durable earnings at a reasonable price.",
  quality_expensive: "Durable or improving earnings with a higher multiple.",
  diversifiers:
    "Holdings whose primary role is exposure to economic drivers materially different from the tech, IT, and AI core: individual stocks in defense, shipping, energy, consumer, and financials, plus country, gold, and bond funds. Sector is evidence for the role, not a rule.",
  speculative_tail: "Unprofitable, binary, or option-value holdings kept small by policy.",
  cash: "Cash and money-market funds.",
  unclassified: "Use only when evidence is insufficient; this sends the holding to review.",
};

/** Render a computed fact as the string value the AI-1 contract expects. */
export function factValueText(fact: ComputedFact): string {
  if (fact.dataGap || fact.value === null) {
    return fact.note ?? "not available";
  }
  if (fact.unit === "usd") {
    return `${(fact.value / 1_000_000).toFixed(2)} million USD`;
  }
  if (fact.unit === "ratio") {
    return fact.value.toFixed(2);
  }
  return String(fact.value);
}

export function buildAi1Input(
  ticker: string,
  instrumentType: string,
  themes: string[],
  facts: ComputedFact[],
  asOf: string,
): Ai1Input {
  return {
    ticker,
    instrumentType,
    themes,
    facts: facts.map((fact) => ({
      factId: fact.factId,
      label: fact.label,
      value: factValueText(fact),
      asOf: fact.period ?? asOf,
    })),
    allowedBuckets: [...bucketValues],
    bucketDefinitions: BUCKET_DEFINITIONS,
  };
}

/** Extract numeric tokens from text, mirroring the AI-2 number checker. */
export function textNumbers(text: string): number[] {
  const matches = [...text.matchAll(/[$€£]?\s*-?\d[\d,]*(?:\.\d+)?%?/g)];
  return matches
    .map((match) => Number(match[0].replace(/[$€£,%\s]/g, "")))
    .filter((value) => Number.isFinite(value));
}

/**
 * Verify every number in the evidence text against the supplied facts and the
 * policy numbers given to the model. Returns the offending tokens so a rejected
 * output can be inspected rather than silently discarded.
 */
export function evidenceNumbersVerified(
  output: Ai1Output,
  facts: ComputedFact[],
  policy: NumberCheckPolicy,
): NumberCheckResult {
  return checkEvidenceNumbers(
    {
      evidence: output.evidence.map((item) => item.claim),
      counterEvidence: output.counterEvidence.map((item) => item.claim),
      rationale: output.rationale,
    },
    facts,
    policy,
  );
}

/** Every cited fact ID must exist in the supplied fact set. */
export function factIdsVerified(output: Ai1Output, facts: ComputedFact[]): boolean {
  const known = new Set(facts.map((fact) => fact.factId));
  const cited = [
    ...output.evidence.flatMap((item) => item.factIds),
    ...output.counterEvidence.flatMap((item) => item.factIds),
  ];
  return cited.every((factId) => known.has(factId));
}

async function loadSystemPrompt(root: string, fitsPreferenceMaxPe: number): Promise<string> {
  const fileContents = await readFile(`${root}/${AI1_PROMPT_FILE}`, "utf8");
  const systemMatch = fileContents.match(
    /## System instructions to send to the model\s+```text\s*([\s\S]*?)```/,
  );
  const requiredOutputMatch = fileContents.match(
    /## Required output[\s\S]*?```json\s*([\s\S]*?)```/,
  );
  if (!systemMatch?.[1] || !requiredOutputMatch?.[1]) {
    throw new Error("AI-1 prompt is missing its pinned instructions.");
  }
  // The valuation boundary is a policy parameter, injected from configuration
  // rather than left as the literal in the prompt file.
  const system = systemMatch[1]
    .trim()
    .replace(/trailing P\/E 25 or below/g, `trailing P/E ${fitsPreferenceMaxPe} or below`)
    .replace(/above P\/E 25 it is/g, `above P/E ${fitsPreferenceMaxPe} it is`);
  return [
    system,
    "Required output example:",
    requiredOutputMatch[1].trim(),
  ].join("\n\n");
}

export interface ClassifyOptions {
  model: string;
  fitsPreferenceMaxPe: number;
  autoAcceptConfidence: number;
  temperature: number;
  contextTokens: number;
  root?: string;
  fetchImpl?: typeof fetch;
}

function unavailable(reason: string, fixHint: string, model: string): Ai1Result {
  return {
    status: "unavailable",
    output: null,
    reason,
    fixHint,
    model,
    promptVersion: AI1_PROMPT_VERSION,
    citedFactIds: [],
    numbersVerified: false,
    factIdsVerified: false,
    rejectedOutput: null,
    offendingTokens: [],
    offendingTexts: [],
  };
}

function invalid(
  reason: string,
  model: string,
  diagnostics: {
    rejectedOutput?: Ai1Output | null;
    offendingTokens?: string[];
    offendingTexts?: string[];
  } = {},
): Ai1Result {
  return {
    status: "invalid",
    output: null,
    reason,
    fixHint: "The model output was rejected; the holding is queued for review.",
    model,
    promptVersion: AI1_PROMPT_VERSION,
    citedFactIds: [],
    numbersVerified: false,
    factIdsVerified: false,
    rejectedOutput: diagnostics.rejectedOutput ?? null,
    offendingTokens: diagnostics.offendingTokens ?? [],
    offendingTexts: diagnostics.offendingTexts ?? [],
  };
}

/**
 * Ask the fast model to classify one holding. Never called without computed
 * facts: an empty fact set returns unavailable rather than letting the model
 * classify from ticker memory.
 */
export async function classifyWithAi1(
  input: Ai1Input,
  facts: ComputedFact[],
  options: ClassifyOptions,
): Promise<Ai1Result> {
  if (facts.length === 0) {
    return unavailable(
      "AI-1 was not called because no computed facts were available.",
      "Fetch fundamentals for this ticker, then run conformity again.",
      options.model,
    );
  }

  const root = options.root ?? process.cwd();
  let systemPrompt: string;
  try {
    systemPrompt = await loadSystemPrompt(root, options.fitsPreferenceMaxPe);
  } catch {
    return unavailable(
      "The AI-1 prompt could not be loaded.",
      "Check that prompts/ai1-classify/v3.md exists.",
      options.model,
    );
  }

  const fetchImpl = options.fetchImpl ?? fetch;
  const attempt = async (): Promise<Response | null> => {
    try {
      return await fetchImpl(`${OLLAMA_BASE_URL}/api/chat`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        signal: AbortSignal.timeout(60_000),
        body: JSON.stringify({
          model: options.model,
          messages: [
            { role: "system", content: systemPrompt },
            { role: "user", content: JSON.stringify(input) },
          ],
          format: z.toJSONSchema(ai1OutputSchema) as unknown as Record<string, unknown>,
          stream: false,
          think: false,
          options: {
            temperature: options.temperature,
            num_ctx: options.contextTokens,
            seed: 42,
          },
        }),
      });
    } catch {
      return null;
    }
  };

  // One regeneration is allowed before the holding is queued.
  for (let attemptIndex = 0; attemptIndex < 2; attemptIndex += 1) {
    const response = await attempt();
    if (!response) {
      return unavailable(
        "Ollama is not running, so AI-1 could not classify this holding.",
        "Start Ollama, then run conformity again.",
        options.model,
      );
    }
    if (!response.ok) {
      return unavailable(
        `Ollama returned HTTP ${response.status}.`,
        "Check that Ollama is running and the configured model is installed.",
        options.model,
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
        options.model,
      );
    }

    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(content);
    } catch {
      if (attemptIndex === 1) {
        return invalid("The model returned text that was not JSON.", options.model);
      }
      continue;
    }

    const parsed = ai1OutputSchema.safeParse(parsedJson);
    if (!parsed.success) {
      if (attemptIndex === 1) {
        return invalid("The model output did not match the AI-1 schema.", options.model);
      }
      continue;
    }

    const output = parsed.data;
    if (!factIdsVerified(output, facts)) {
      if (attemptIndex === 1) {
        return invalid("The model cited a fact ID that was not supplied.", options.model, {
          rejectedOutput: output,
        });
      }
      continue;
    }
    const numberCheck = evidenceNumbersVerified(output, facts, {
      fitsPreferenceMaxPe: options.fitsPreferenceMaxPe,
      autoAcceptConfidence: options.autoAcceptConfidence,
    });
    if (!numberCheck.verified) {
      if (attemptIndex === 1) {
        return invalid(
          "The model used a number that was not computed from the supplied facts.",
          options.model,
          {
            rejectedOutput: output,
            offendingTokens: numberCheck.offendingTokens,
            offendingTexts: numberCheck.offendingTexts,
          },
        );
      }
      continue;
    }

    return {
      status: "ok",
      output,
      reason: null,
      fixHint: null,
      model: options.model,
      promptVersion: AI1_PROMPT_VERSION,
      citedFactIds: [
        ...new Set([
          ...output.evidence.flatMap((item) => item.factIds),
          ...output.counterEvidence.flatMap((item) => item.factIds),
        ]),
      ],
      numbersVerified: true,
      factIdsVerified: true,
      rejectedOutput: null,
      offendingTokens: [],
      offendingTexts: [],
    };
  }

  return invalid("The model output was rejected after one regeneration.", options.model);
}
