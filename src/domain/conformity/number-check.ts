import type { ComputedFact } from "@/domain/fundamentals/facts";

/**
 * AI-1 number checker.
 *
 * Deterministic code owns the numbers. The model may restate a supplied fact,
 * round it, or convert it between dollars, thousands, millions, and billions —
 * but it may not introduce a figure the code did not compute.
 *
 * The checker recognises:
 *   - exact supplied fact values;
 *   - the rendered fact values shown to the model;
 *   - legitimate rounding of a supplied value;
 *   - unit conversions among dollars, thousands, millions, and billions;
 *   - policy numbers supplied in the prompt, such as the P/E ceiling;
 *   - dates and years from supplied fact periods;
 *   - percentages only when they match a supplied percentage fact.
 *
 * It still rejects invented financial figures, derived ratios the code did not
 * compute, price targets, and numbers from outside knowledge.
 */

export interface NumberCheckPolicy {
  /** The configured fits-preference P/E ceiling, supplied in the prompt. */
  fitsPreferenceMaxPe: number;
  /**
   * The configured auto-accept confidence threshold, supplied in the prompt.
   * The model may name it when explaining why it flagged a holding for review.
   */
  autoAcceptConfidence: number;
}

export interface NumberCheckResult {
  verified: boolean;
  /** The exact numeric tokens that failed verification. */
  offendingTokens: string[];
  /** The evidence or rationale text containing each offending token. */
  offendingTexts: string[];
}

/** A number the checker will accept, with the reason it is allowed. */
interface AllowedNumber {
  value: number;
  /** Where the number came from, for diagnostics. */
  origin: string;
  /**
   * The unit the number is expressed in. A percentage token may only match an
   * entry whose unit is "pct", so a dollar figure can never satisfy a
   * percentage claim.
   */
  unit: string;
}

const DATE_PATTERN = /\b\d{4}-\d{2}-\d{2}\b/g;
const NUMBER_PATTERN = /[$€£]?\s*-?\d[\d,]*(?:\.\d+)?%?/g;

/**
 * Words that turn a bare year into a quantity. "2027 million" is a dollar
 * figure, not a period, so it must be checked as a number.
 */
const QUANTITY_WORDS =
  /^\s*(?:thousand|million|billion|trillion|k\b|m\b|bn\b|mm\b|usd|dollars?|shares?|percent|%)/i;

/**
 * Relative tolerance for rounding, with an absolute floor for small values.
 *
 * A token written without decimals may be a rounded restatement of a supplied
 * value, so it is allowed to differ by up to half a unit in its last place.
 */
function withinTolerance(token: number, candidate: number, decimals: number): boolean {
  const relative = Math.max(0.005, Math.abs(candidate) * 0.001);
  const rounding = decimals === 0 ? 0.5 : 0.5 * 10 ** -decimals;
  return Math.abs(token - candidate) <= Math.max(relative, rounding);
}

/** How many decimal places a numeric token was written with. */
function decimalsOf(raw: string): number {
  const cleaned = raw.replace(/[$€£,%\s]/g, "");
  const dot = cleaned.indexOf(".");
  return dot === -1 ? 0 : cleaned.length - dot - 1;
}

/**
 * Build the set of numbers the model may legitimately restate.
 *
 * Unit conversions are one-directional: a fact stored in dollars may be
 * restated in thousands, millions, or billions, but not scaled up into a
 * larger unit than it is.
 */
export function allowedNumbers(
  facts: ComputedFact[],
  policy: NumberCheckPolicy,
): AllowedNumber[] {
  const allowed: AllowedNumber[] = [];

  for (const fact of facts) {
    if (fact.value === null) {
      // A text fact carries its content in the note, such as a SIC
      // description. Any number inside that supplied text may be restated.
      if (fact.unit === "text" && fact.note) {
        for (const match of fact.note.matchAll(NUMBER_PATTERN)) {
          const numeric = Number(match[0].replace(/[$€£,%\s]/g, ""));
          if (Number.isFinite(numeric)) {
            allowed.push({ value: numeric, origin: `${fact.factId} (text)`, unit: "text" });
          }
        }
      }
      continue;
    }
    const value = fact.value;
    allowed.push({ value, origin: `${fact.factId} (exact)`, unit: fact.unit });

    if (fact.unit === "usd") {
      allowed.push({ value: value / 1_000, origin: `${fact.factId} (thousands)`, unit: "usd" });
      allowed.push({ value: value / 1_000_000, origin: `${fact.factId} (millions)`, unit: "usd" });
      allowed.push({
        value: value / 1_000_000_000,
        origin: `${fact.factId} (billions)`,
        unit: "usd",
      });
    }
    if (fact.unit === "shares") {
      allowed.push({ value: value / 1_000_000, origin: `${fact.factId} (millions)`, unit: "shares" });
    }
  }

  // Policy numbers supplied in the prompt. The model may name the ceiling it
  // was given; it may not invent a different one. The ceiling is a ratio, not
  // a percentage, so it cannot satisfy a percentage claim.
  allowed.push({
    value: policy.fitsPreferenceMaxPe,
    origin: "policy.fitsPreferenceMaxPe",
    unit: "ratio",
  });

  // The confidence threshold is also supplied in the prompt, and the model
  // cites it when explaining a review flag. It is a ratio, not a percentage.
  allowed.push({
    value: policy.autoAcceptConfidence,
    origin: "policy.autoAcceptConfidence",
    unit: "ratio",
  });

  return allowed;
}

/** Dates and years the model may mention, taken from supplied fact periods. */
export function allowedDates(facts: ComputedFact[]): { dates: string[]; years: number[] } {
  const dates = new Set<string>();
  const years = new Set<number>();
  for (const fact of facts) {
    if (!fact.period) continue;
    const dateMatch = fact.period.match(/^\d{4}-\d{2}-\d{2}$/);
    if (dateMatch) {
      dates.add(fact.period);
      years.add(Number(fact.period.slice(0, 4)));
    }
  }
  return { dates: [...dates], years: [...years] };
}

/**
 * Check one piece of text against the supplied facts.
 *
 * Dates are verified first and removed, so a year like 2027 is not mistaken for
 * an invented financial figure. Everything left must match a supplied number.
 */
export function checkText(
  text: string,
  facts: ComputedFact[],
  policy: NumberCheckPolicy,
): { offendingTokens: string[] } {
  const allowed = allowedNumbers(facts, policy);
  const { dates, years } = allowedDates(facts);
  const offending: string[] = [];

  // Verify and strip dates first.
  let remainder = text;
  for (const match of text.matchAll(DATE_PATTERN)) {
    const token = match[0];
    if (!dates.includes(token)) offending.push(token);
    remainder = remainder.replace(token, " ");
  }

  // A bare four-digit year is only treated as a year when it is not part of a
  // larger number such as "2000 million". Numbers are matched first, and a
  // year-shaped token is accepted when it matches a supplied period year.
  for (const match of remainder.matchAll(NUMBER_PATTERN)) {
    const raw = match[0];
    const isPercent = raw.trim().endsWith("%");
    const numeric = Number(raw.replace(/[$€£,%\s]/g, ""));
    if (!Number.isFinite(numeric)) continue;

    // A percentage is only allowed when it matches a supplied percentage fact.
    // The unit is tracked explicitly, so a dollar or ratio fact can never
    // satisfy a percentage claim.
    const candidates = isPercent
      ? allowed.filter((entry) => entry.unit === "pct")
      : allowed;

    const decimals = decimalsOf(raw);
    const matches = candidates.some((entry) =>
      withinTolerance(numeric, entry.value, decimals),
    );
    if (matches) continue;

    // A year from a supplied period is allowed even though it is not a fact
    // value. Only a bare four-digit token qualifies, and only when the text
    // after it does not turn it into a quantity: "2027 million" is a dollar
    // figure, not a period.
    const after = remainder.slice((match.index ?? 0) + raw.length);
    if (
      !isPercent &&
      /^(?:19|20)\d{2}$/.test(raw.trim()) &&
      years.includes(numeric) &&
      !QUANTITY_WORDS.test(after)
    ) {
      continue;
    }

    offending.push(raw.trim());
  }

  return { offendingTokens: offending };
}

export interface EvidenceTexts {
  evidence: string[];
  counterEvidence: string[];
  rationale: string;
}

/** Check every piece of model-written text against the supplied facts. */
export function checkEvidenceNumbers(
  texts: EvidenceTexts,
  facts: ComputedFact[],
  policy: NumberCheckPolicy,
): NumberCheckResult {
  const offendingTokens: string[] = [];
  const offendingTexts: string[] = [];

  const all = [...texts.evidence, ...texts.counterEvidence, texts.rationale];
  for (const text of all) {
    const result = checkText(text, facts, policy);
    if (result.offendingTokens.length > 0) {
      offendingTokens.push(...result.offendingTokens);
      offendingTexts.push(text);
    }
  }

  return {
    verified: offendingTokens.length === 0,
    offendingTokens: [...new Set(offendingTokens)],
    offendingTexts: [...new Set(offendingTexts)],
  };
}
