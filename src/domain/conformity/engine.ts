import type { KeelConfig } from "@/config/loader";

/**
 * Pure conformity engine.
 *
 * `evaluate()` takes positions, their bucket assignments, and the active
 * policy profile, and returns a snapshot. It performs no I/O, reads no
 * environment, and hard-codes no policy number: every threshold, weight, and
 * tolerance comes from the supplied profile.
 */

export type BucketId =
  | "fits_preference"
  | "quality_expensive"
  | "diversifiers"
  | "speculative_tail"
  | "cash"
  | "unclassified";

export interface EnginePosition {
  ticker: string;
  accountId: string;
  marketValueUsdCents: number;
  bucket: BucketId;
  instrumentType: string;
  themes: string[];
}

export interface BucketConformity {
  bucket: BucketId;
  weightPct: number;
  targetPct: number;
  band: [number, number];
  status: "in_band" | "below_min" | "above_max" | "violation";
  distanceToBandPp: number;
  distanceToTargetPp: number;
  headroomPp?: number;
  valueUsdCents: number;
  distanceToBandUsdCents: number;
}

export interface Violation {
  rule: string;
  bucket?: BucketId;
  severity: "info" | "warn" | "critical";
  weightPct?: number;
  minPct?: number;
  maxPct?: number;
  distancePp: number;
  pointsLost: number;
  positions: string[];
  daysOpen?: number;
  message: string;
}

export interface ConformityResult {
  score: number;
  totalValueUsdCents: number;
  buckets: BucketConformity[];
  violations: Violation[];
  /** Rules that were evaluated, with their weights, for the score denominator. */
  evaluatedRules: Array<{ rule: string; weight: number }>;
  /** Rules skipped and why, so the snapshot can say so plainly. */
  skippedRules: Array<{ rule: string; reason: string }>;
}

const BUCKET_ORDER: BucketId[] = [
  "fits_preference",
  "quality_expensive",
  "diversifiers",
  "speculative_tail",
  "cash",
  "unclassified",
];

/** Instrument types exempt from the single-name cap. */
const SINGLE_NAME_EXEMPT_TYPES = new Set([
  "money_market_fund",
  "bond_fund",
  "etf",
  "etf_gold",
]);

/** Instrument types exempt from the minimum-meaningful-position check. */
const MIN_POSITION_EXEMPT_TYPES = new Set(["money_market_fund"]);

/**
 * Signed cents to reach the nearest band edge: negative means trim, positive
 * means add, per OpenAPI 1.2.0.
 */
function signedBandDistanceUsdCents(
  weightPct: number,
  minPct: number,
  maxPct: number,
  totalValueUsdCents: number,
): number {
  if (weightPct < minPct) {
    return Math.round(((minPct - weightPct) / 100) * totalValueUsdCents);
  }
  if (weightPct > maxPct) {
    return -Math.round(((weightPct - maxPct) / 100) * totalValueUsdCents);
  }
  return 0;
}

/** Largest positions in a bucket by value, for naming in a violation. */
function largestPositionsInBucket(
  positions: EnginePosition[],
  bucket: BucketId,
  limit = 5,
): string[] {
  const byTicker = new Map<string, number>();
  for (const position of positions) {
    if (position.bucket !== bucket) continue;
    byTicker.set(
      position.ticker,
      (byTicker.get(position.ticker) ?? 0) + position.marketValueUsdCents,
    );
  }
  return [...byTicker.entries()]
    .sort((left, right) => right[1] - left[1] || left[0].localeCompare(right[0]))
    .slice(0, limit)
    .map(([ticker]) => ticker);
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function penaltyFor(
  distancePp: number,
  weight: number,
  tolerancePp: number,
  curve: "linear" | "quadratic" | "step",
): number {
  if (distancePp <= 0 || tolerancePp <= 0) return 0;
  const ratio = Math.min(1, distancePp / tolerancePp);
  if (curve === "quadratic") return weight * ratio * ratio;
  if (curve === "step") return ratio >= 1 ? weight : 0;
  return weight * ratio;
}

function severityFor(
  distancePp: number,
  warnPp: number,
  criticalPp: number,
): "info" | "warn" | "critical" {
  if (distancePp >= criticalPp) return "critical";
  if (distancePp >= warnPp) return "warn";
  return "info";
}

export function evaluate(
  positions: EnginePosition[],
  policy: KeelConfig,
): ConformityResult {
  const totalValueUsdCents = positions.reduce(
    (sum, position) => sum + position.marketValueUsdCents,
    0,
  );

  const valueByBucket = new Map<BucketId, number>();
  for (const bucket of BUCKET_ORDER) valueByBucket.set(bucket, 0);
  for (const position of positions) {
    valueByBucket.set(
      position.bucket,
      (valueByBucket.get(position.bucket) ?? 0) + position.marketValueUsdCents,
    );
  }

  // Cash is a sub-bucket of diversifiers: the diversifiers band measures
  // ballast including cash, while the cash band measures the cushion alone.
  const diversifiersIncludingCash =
    (valueByBucket.get("diversifiers") ?? 0) + (valueByBucket.get("cash") ?? 0);

  const weightOf = (bucket: BucketId): number =>
    totalValueUsdCents > 0
      ? ((valueByBucket.get(bucket) ?? 0) / totalValueUsdCents) * 100
      : 0;

  const weightOfDiversifiers = (): number =>
    totalValueUsdCents > 0 ? (diversifiersIncludingCash / totalValueUsdCents) * 100 : 0;

  const buckets: BucketConformity[] = [];
  const violations: Violation[] = [];
  const evaluatedRules: Array<{ rule: string; weight: number }> = [];
  const skippedRules: Array<{ rule: string; reason: string }> = [];

  const { policy: policyValues, conformity } = policy;
  const curve = conformity.deductionCurve;
  const bandTolerance = conformity.tolerancePp.bands;
  const capTolerance = conformity.tolerancePp.caps;
  const warnPp = conformity.severityPp.warn;
  const criticalPp = conformity.severityPp.critical;

  // --- Bucket bands -------------------------------------------------------
  const bandRules: Array<{
    bucket: BucketId;
    targetPct: number;
    minPct: number;
    maxPct: number;
    weight: number;
    rule: string;
  }> = [
    {
      bucket: "fits_preference",
      targetPct: policyValues.fitsPreference.targetPct,
      minPct: policyValues.fitsPreference.minPct,
      maxPct: policyValues.fitsPreference.maxPct,
      weight: conformity.ruleWeight.fitsPreferenceBand,
      rule: "fits_preference_band",
    },
    {
      bucket: "quality_expensive",
      targetPct: policyValues.qualityExpensive.targetPct,
      minPct: policyValues.qualityExpensive.minPct,
      maxPct: policyValues.qualityExpensive.maxPct,
      weight: conformity.ruleWeight.qualityExpensiveBand,
      rule: "quality_expensive_band",
    },
    {
      bucket: "diversifiers",
      targetPct: policyValues.diversifiers.targetPct,
      minPct: policyValues.diversifiers.minPct,
      maxPct: policyValues.diversifiers.maxPct,
      weight: conformity.ruleWeight.diversifiersBand,
      rule: "diversifiers_band",
    },
    {
      bucket: "cash",
      targetPct: policyValues.cash.targetPct,
      minPct: policyValues.cash.minPct,
      maxPct: policyValues.cash.maxPct,
      weight: conformity.ruleWeight.cashBand,
      rule: "cash_band",
    },
  ];

  for (const rule of bandRules) {
    const weightPct =
      rule.bucket === "diversifiers" ? weightOfDiversifiers() : weightOf(rule.bucket);
    const valueUsdCents =
      rule.bucket === "diversifiers"
        ? diversifiersIncludingCash
        : valueByBucket.get(rule.bucket) ?? 0;
    const distanceToTargetPp = weightPct - rule.targetPct;
    let distanceToBandPp = 0;
    let status: BucketConformity["status"] = "in_band";
    if (weightPct < rule.minPct) {
      distanceToBandPp = rule.minPct - weightPct;
      status = "below_min";
    } else if (weightPct > rule.maxPct) {
      distanceToBandPp = weightPct - rule.maxPct;
      status = "above_max";
    }

    const headroomPp =
      weightPct <= rule.maxPct ? rule.maxPct - weightPct : undefined;

    buckets.push({
      bucket: rule.bucket,
      weightPct: round2(weightPct),
      targetPct: rule.targetPct,
      band: [rule.minPct, rule.maxPct],
      status,
      distanceToBandPp: round2(distanceToBandPp),
      distanceToTargetPp: round2(distanceToTargetPp),
      ...(headroomPp !== undefined ? { headroomPp: round2(headroomPp) } : {}),
      valueUsdCents,
      distanceToBandUsdCents: signedBandDistanceUsdCents(
        weightPct,
        rule.minPct,
        rule.maxPct,
        totalValueUsdCents,
      ),
    });

    evaluatedRules.push({ rule: rule.rule, weight: rule.weight });

    if (distanceToBandPp > 0) {
      const pointsLost = penaltyFor(
        distanceToBandPp,
        rule.weight,
        bandTolerance,
        curve,
      );
      const direction = status === "below_min" ? "below" : "above";
      violations.push({
        rule: rule.rule,
        bucket: rule.bucket,
        severity: severityFor(distanceToBandPp, warnPp, criticalPp),
        weightPct: round2(weightPct),
        minPct: rule.minPct,
        maxPct: rule.maxPct,
        distancePp: round2(distanceToBandPp),
        pointsLost: round2(pointsLost),
        positions: largestPositionsInBucket(positions, rule.bucket),
        message: `${rule.bucket.replace(/_/g, " ")} is ${round2(weightPct)}%, ${round2(distanceToBandPp)} percentage points ${direction} its ${direction === "below" ? rule.minPct : rule.maxPct}% ${direction === "below" ? "minimum" : "maximum"}.`,
      });
    }
  }

  // --- Speculative tail cap ----------------------------------------------
  {
    const weightPct = weightOf("speculative_tail");
    const valueUsdCents = valueByBucket.get("speculative_tail") ?? 0;
    const maxPct = policyValues.speculativeTail.maxPct;
    const distanceToBandPp = Math.max(0, weightPct - maxPct);
    const headroomPp = weightPct <= maxPct ? maxPct - weightPct : undefined;

    buckets.push({
      bucket: "speculative_tail",
      weightPct: round2(weightPct),
      targetPct: policyValues.speculativeTail.targetPct,
      band: [0, maxPct],
      status: distanceToBandPp > 0 ? "above_max" : "in_band",
      distanceToBandPp: round2(distanceToBandPp),
      distanceToTargetPp: round2(weightPct - policyValues.speculativeTail.targetPct),
      ...(headroomPp !== undefined ? { headroomPp: round2(headroomPp) } : {}),
      valueUsdCents,
      distanceToBandUsdCents: signedBandDistanceUsdCents(
        weightPct,
        0,
        maxPct,
        totalValueUsdCents,
      ),
    });

    const weight = conformity.ruleWeight.speculativeTailCap;
    evaluatedRules.push({ rule: "speculative_tail_cap", weight });

    if (distanceToBandPp > 0) {
      const pointsLost = penaltyFor(distanceToBandPp, weight, capTolerance, curve);
      violations.push({
        rule: "speculative_tail_cap",
        bucket: "speculative_tail",
        severity: severityFor(distanceToBandPp, warnPp, criticalPp),
        weightPct: round2(weightPct),
        maxPct,
        distancePp: round2(distanceToBandPp),
        pointsLost: round2(pointsLost),
        positions: positions
          .filter((position) => position.bucket === "speculative_tail")
          .map((position) => position.ticker),
        message: `Speculative tail is ${round2(weightPct)}% against a ${maxPct}% cap (${round2(distanceToBandPp)} percentage points over).`,
      });
    }
  }

  // --- Unclassified maximum ----------------------------------------------
  {
    const weightPct = weightOf("unclassified");
    const valueUsdCents = valueByBucket.get("unclassified") ?? 0;
    const tolerancePct = policyValues.unclassifiedTolerancePct;
    const distanceToBandPp = Math.max(0, weightPct - tolerancePct);

    buckets.push({
      bucket: "unclassified",
      weightPct: round2(weightPct),
      targetPct: 0,
      band: [0, tolerancePct],
      status: distanceToBandPp > 0 ? "violation" : "in_band",
      distanceToBandPp: round2(distanceToBandPp),
      distanceToTargetPp: round2(weightPct),
      valueUsdCents,
      distanceToBandUsdCents: signedBandDistanceUsdCents(
        weightPct,
        0,
        tolerancePct,
        totalValueUsdCents,
      ),
    });

    const weight = conformity.ruleWeight.unclassifiedMax;
    evaluatedRules.push({ rule: "unclassified_max", weight });

    if (distanceToBandPp > 0) {
      const pointsLost = penaltyFor(distanceToBandPp, weight, capTolerance, curve);
      const tickers = positions
        .filter((position) => position.bucket === "unclassified")
        .map((position) => position.ticker);
      violations.push({
        rule: "unclassified_max",
        bucket: "unclassified",
        severity: severityFor(distanceToBandPp, warnPp, criticalPp),
        weightPct: round2(weightPct),
        maxPct: tolerancePct,
        distancePp: round2(distanceToBandPp),
        pointsLost: round2(pointsLost),
        positions: tickers,
        message: `${tickers.join(", ")} ${tickers.length === 1 ? "is" : "are"} unclassified and need a bucket decision.`,
      });
    }
  }

  // --- Single-name cap ----------------------------------------------------
  {
    const capPct = policyValues.singleNameCapPct;
    const weight = conformity.ruleWeight.singleNameCap;
    evaluatedRules.push({ rule: "single_name_cap", weight });

    const byTicker = new Map<string, { value: number; exempt: boolean }>();
    for (const position of positions) {
      const existing = byTicker.get(position.ticker);
      const exempt = SINGLE_NAME_EXEMPT_TYPES.has(position.instrumentType);
      if (existing) {
        existing.value += position.marketValueUsdCents;
        existing.exempt = existing.exempt && exempt;
      } else {
        byTicker.set(position.ticker, {
          value: position.marketValueUsdCents,
          exempt,
        });
      }
    }

    for (const [ticker, entry] of byTicker) {
      if (entry.exempt) continue;
      const weightPct =
        totalValueUsdCents > 0 ? (entry.value / totalValueUsdCents) * 100 : 0;
      const distancePp = Math.max(0, weightPct - capPct);
      if (distancePp <= 0) continue;
      const pointsLost = penaltyFor(distancePp, weight, capTolerance, curve);
      violations.push({
        rule: "single_name_cap",
        severity: severityFor(distancePp, warnPp, criticalPp),
        weightPct: round2(weightPct),
        maxPct: capPct,
        distancePp: round2(distancePp),
        pointsLost: round2(pointsLost),
        positions: [ticker],
        message: `${ticker} is ${round2(weightPct)}% of the portfolio, above the ${capPct}% single-name cap.`,
      });
    }
  }

  // --- Theme cap (only when theme tags exist) -----------------------------
  {
    const themeCaps = policyValues.themeCapPct;
    const taggedPositions = positions.filter((position) => position.themes.length > 0);
    if (taggedPositions.length === 0) {
      skippedRules.push({
        rule: "theme_cap",
        reason:
          "No theme tags are stored, so the theme cap was not evaluated and is excluded from the score denominator.",
      });
    } else {
      const weight = conformity.ruleWeight.themeCap;
      evaluatedRules.push({ rule: "theme_cap", weight });
      for (const [theme, capPct] of Object.entries(themeCaps)) {
        const value = taggedPositions
          .filter((position) => position.themes.includes(theme))
          .reduce((sum, position) => sum + position.marketValueUsdCents, 0);
        const weightPct = totalValueUsdCents > 0 ? (value / totalValueUsdCents) * 100 : 0;
        const distancePp = Math.max(0, weightPct - capPct);
        if (distancePp <= 0) continue;
        const pointsLost = penaltyFor(distancePp, weight, capTolerance, curve);
        violations.push({
          rule: "theme_cap",
          severity: severityFor(distancePp, warnPp, criticalPp),
          weightPct: round2(weightPct),
          maxPct: capPct,
          distancePp: round2(distancePp),
          pointsLost: round2(pointsLost),
          positions: taggedPositions
            .filter((position) => position.themes.includes(theme))
            .map((position) => position.ticker),
          message: `Theme ${theme} is ${round2(weightPct)}% of the portfolio, above its ${capPct}% cap.`,
        });
      }
    }
  }

  // --- Minimum meaningful position (flag only, no score penalty) ----------
  {
    const minPct = policyValues.minMeaningfulPositionPct;
    // Aggregate by company across accounts, as the single-name cap does.
    // Cash and money-market holdings are exempt.
    const byTicker = new Map<string, { value: number; exempt: boolean }>();
    for (const position of positions) {
      const existing = byTicker.get(position.ticker);
      const exempt = MIN_POSITION_EXEMPT_TYPES.has(position.instrumentType);
      if (existing) {
        existing.value += position.marketValueUsdCents;
        existing.exempt = existing.exempt && exempt;
      } else {
        byTicker.set(position.ticker, {
          value: position.marketValueUsdCents,
          exempt,
        });
      }
    }

    for (const [ticker, entry] of byTicker) {
      if (entry.exempt) continue;
      const weightPct =
        totalValueUsdCents > 0 ? (entry.value / totalValueUsdCents) * 100 : 0;
      if (weightPct > 0 && weightPct < minPct) {
        violations.push({
          rule: "min_meaningful_position",
          severity: "info",
          weightPct: round2(weightPct),
          minPct,
          distancePp: round2(minPct - weightPct),
          pointsLost: 0,
          positions: [ticker],
          message: `${ticker} is ${round2(weightPct)}% of the portfolio, below the ${minPct}% minimum meaningful position.`,
        });
      }
    }
  }

  const totalWeight = evaluatedRules.reduce((sum, rule) => sum + rule.weight, 0);
  const totalPenalty = violations.reduce((sum, violation) => sum + violation.pointsLost, 0);
  const score =
    totalWeight > 0 ? round2(100 * (1 - totalPenalty / totalWeight)) : 100;

  return {
    score: Math.max(0, Math.min(100, score)),
    totalValueUsdCents,
    buckets,
    violations,
    evaluatedRules,
    skippedRules,
  };
}
