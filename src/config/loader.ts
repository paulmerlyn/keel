import { readFile } from "node:fs/promises";
import path from "node:path";
import { parse } from "yaml";
import { z } from "zod";
import { parameterRegistry } from "./registry";

const pct = z.number().finite().min(0).max(100);
const ratio = z.number().finite();

const bucketSchema = z.object({
  targetPct: pct,
  minPct: pct,
  maxPct: pct,
}).strict();

const configSchema = z.object({
  profile: z.object({ name: z.string().min(1), version: z.number().int().positive() }).strict(),
  policy: z.object({
    fitsPreference: bucketSchema,
    qualityExpensive: bucketSchema,
    speculativeTail: z.object({ targetPct: pct, maxPct: pct }).strict(),
    diversifiers: bucketSchema,
    cash: bucketSchema,
    singleNameCapPct: pct,
    themeCapPct: z.record(z.string(), pct),
    minMeaningfulPositionPct: pct,
    unclassifiedTolerancePct: pct,
    unclassifiedGraceDays: z.number().int().min(0).max(30),
  }).strict(),
  conformity: z.object({
    ruleWeight: z.object({
      fitsPreferenceBand: ratio,
      qualityExpensiveBand: ratio,
      diversifiersBand: ratio,
      cashBand: ratio,
      speculativeTailCap: ratio,
      singleNameCap: ratio,
      themeCap: ratio,
      unclassifiedMax: ratio,
      accountConcentration: ratio,
    }).strict(),
    tolerancePp: z.object({ bands: ratio, caps: ratio }).strict(),
    severityPp: z.object({ warn: ratio, critical: ratio }).strict(),
    deductionCurve: z.enum(["linear", "quadratic", "step"]),
    driftLookbackDays: z.number().int().min(7).max(365),
  }).strict(),
  classification: z.object({
    fitsPreferenceMaxPe: ratio,
    peCeilingMarginPct: pct,
    autoAcceptConfidence: ratio,
    overridePersistence: z.enum(["until_changed", "expires"]),
    overrideExpiryDays: z.number().int().min(30).max(1095),
    deterministicRulesFirst: z.boolean(),
  }).strict(),
  scorecard: z.object({
    testWeight: z.object({ debt: pct, cash: pct, roic: pct, stability: pct, valuation: pct }).strict(),
    maxNetDebtToEbitda: ratio,
    minInterestCoverage: ratio,
    minFcfMarginPct: z.number().min(-10).max(30),
    minFcfConversion: ratio,
    minRoicPct: z.number().min(0).max(30),
    maxEarningsVariability: ratio,
    maxPe: ratio,
    maxPeHistoryPercentile: pct,
    trafficLight: z.object({ greenMinScore: z.number().min(0).max(100), amberMinScore: z.number().min(0).max(100) }).strict(),
  }).strict(),
  stress: z.object({
    presetShockPct: z.record(z.string(), z.record(z.string(), z.number().min(-90).max(100))),
    betaWindowTradingDays: z.number().int().min(60).max(756),
    betaShrinkageToOne: ratio,
    reverseTargetLossPct: z.number().min(1).max(50),
  }).strict(),
  actionQueue: z.object({
    assertivenessMode: z.enum(["flags_only", "sized", "sized_with_funding"]),
    minTradeUsd: z.number().min(0).max(50000),
    minTradePct: pct,
    maxTurnoverPctPerMonth: pct,
    maxCardsPerWeek: z.number().int().min(1).max(20),
    confidenceFloor: z.number().min(0.30).max(0.95),
    rejectionCooldownDays: z.number().int().min(0).max(180),
    counterargumentRequired: z.boolean(),
    accountPreference: z.object({ speculative: z.string() }).strict(),
    fundingSourcePreference: z.array(z.enum(["cash_above_floor", "overweight_bucket", "weakest_scorecard"])),
    sizeRoundingUsd: z.number().min(1).max(5000),
    staleDataBlockDays: z.object({ prices: z.number().int().min(0).max(30), positions: z.number().int().min(0).max(30) }).strict(),
  }).strict(),
  watchlist: z.object({
    universe: z.array(z.string()),
    minMarketCapUsd: z.number().int(),
    lanes: z.object({
      fitsPreference: z.object({ enabled: z.boolean(), maxAdditionsPerWeek: z.number().int().min(0).max(20) }).strict(),
      qualityExpensive: z.object({ enabled: z.boolean(), maxAdditionsPerWeek: z.number().int().min(0).max(20), requireEntryTrigger: z.boolean() }).strict(),
      diversifiers: z.object({ enabled: z.boolean(), maxAdditionsPerWeek: z.number().int().min(0).max(20), maxBeta: ratio, maxCorrelationWithPortfolio: z.number().min(-1).max(1) }).strict(),
      speculativeTail: z.object({ enabled: z.boolean(), maxAdditionsPerWeek: z.number().int().min(0).max(20), requireTailHeadroom: z.boolean(), requireDatedMilestone: z.boolean() }).strict(),
      cash: z.object({ enabled: z.boolean(), maxAdditionsPerWeek: z.number().int().min(0).max(20) }).strict(),
    }).strict(),
    requireBucketHeadroom: z.boolean(),
    qualityGates: z.object({ requireGaapProfit: z.boolean(), requirePositiveFcf: z.boolean(), useScorecardLeverageGate: z.boolean(), useScorecardRoicGate: z.boolean() }).strict(),
    valuationCeiling: z.object({ useScorecardMaxPe: z.boolean(), useScorecardMaxPeHistoryPercentile: z.boolean() }).strict(),
    themeCapPct: z.record(z.string(), pct),
    sectorCapPct: z.record(z.string(), pct),
    maxAdditionsPerWeek: z.number().int().min(1).max(20),
    removalTriggers: z.array(z.enum(["quality", "valuation", "expiry"])),
    candidateExpiryDays: z.number().int().min(7).max(365),
    entryTriggerTypes: z.array(z.enum(["price", "earnings", "guidance"])),
    entryTriggerDiscountPct: pct,
    maxOverlapWithHoldingsPct: pct,
    reviewCadenceDays: z.number().int().min(1).max(90),
  }).strict(),
  ai: z.object({
    model: z.object({ primary: z.string().min(1), fast: z.string().min(1), embedder: z.string().min(1) }).strict(),
    temperature: z.record(z.string(), z.number().min(0).max(1)),
    contextTokens: z.object({ default: z.number().int().min(4096).max(131072), longFiling: z.number().int().min(4096).max(131072) }).strict(),
    promptVersion: z.string().min(1),
    citationRequired: z.boolean(),
    confidenceFloor: z.record(z.string(), z.number().min(0).max(0.95)),
  }).strict(),
  data: z.object({
    refreshCadenceDays: z.record(z.string(), z.number().int().min(0).max(30)),
    stalenessLimitDays: z.record(z.string(), z.number().int().min(0).max(30)),
    sec: z.object({
      userAgent: z.string().min(1),
      rateLimitPerSecond: z.number().min(0.1).max(10),
      timeoutMs: z.number().int().min(1000).max(120000),
    }).strict(),
    priceSource: z.enum(["tiingo", "stooq", "manual"]),
    portfolioSource: z.enum(["real", "demo"]),
    backup: z.object({ enabled: z.boolean(), cadence: z.enum(["daily", "weekly"]), keepCount: z.number().int().min(1).max(90), path: z.string().min(1) }).strict(),
  }).strict(),
}).strict();

export type KeelConfig = z.infer<typeof configSchema>;

export interface ConfigValidationIssue {
  parameter: string;
  message: string;
}

export class ConfigValidationError extends Error {
  issues: ConfigValidationIssue[];
  constructor(issues: ConfigValidationIssue[]) {
    super("Configuration is invalid; nothing was applied.");
    this.name = "ConfigValidationError";
    this.issues = issues;
  }
}

export function flattenConfig(value: unknown, prefix = ""): Record<string, unknown> {
  const output: Record<string, unknown> = {};
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    if (prefix) output[prefix] = value;
    return output;
  }
  for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
    const next = prefix ? `${prefix}.${key}` : key;
    if (child !== null && typeof child === "object" && !Array.isArray(child)) {
      Object.assign(output, flattenConfig(child, next));
    } else if (Array.isArray(child)) {
      output[next] = child;
    } else {
      output[next] = child;
    }
  }
  return output;
}

function crossCheckConfig(config: KeelConfig): ConfigValidationIssue[] {
  const issues: ConfigValidationIssue[] = [];
  const targetSum =
    config.policy.fitsPreference.targetPct +
    config.policy.qualityExpensive.targetPct +
    config.policy.speculativeTail.targetPct +
    config.policy.diversifiers.targetPct;
  if (targetSum !== 100) {
    issues.push({ parameter: "policy.*.targetPct", message: "The four bucket targets must sum to 100 percentage points." });
  }

  const orderedBuckets = [
    ["policy.fitsPreference", config.policy.fitsPreference],
    ["policy.qualityExpensive", config.policy.qualityExpensive],
    ["policy.diversifiers", config.policy.diversifiers],
    ["policy.cash", config.policy.cash],
  ] as const;
  for (const [prefix, bucket] of orderedBuckets) {
    if (bucket.minPct > bucket.targetPct || bucket.targetPct > bucket.maxPct) {
      issues.push({ parameter: prefix, message: "The target must lie between minPct and maxPct." });
    }
    if (bucket.minPct > bucket.maxPct) {
      issues.push({ parameter: prefix, message: "minPct must not exceed maxPct." });
    }
  }
  if (config.policy.speculativeTail.targetPct > config.policy.speculativeTail.maxPct) {
    issues.push({ parameter: "policy.speculativeTail", message: "The speculative-tail target must not exceed its maximum." });
  }

  const weights = Object.values(config.scorecard.testWeight);
  if (weights.reduce((sum, weight) => sum + weight, 0) !== 100) {
    issues.push({ parameter: "scorecard.testWeight", message: "The five scorecard weights must sum to 100 percentage points." });
  }

  const ruleWeightKeys = [
    "fitsPreferenceBand", "qualityExpensiveBand", "diversifiersBand", "cashBand",
    "speculativeTailCap", "singleNameCap", "themeCap", "unclassifiedMax", "accountConcentration",
  ] as const;
  for (const key of ruleWeightKeys) {
    if (!(key in config.conformity.ruleWeight)) {
      issues.push({ parameter: `conformity.ruleWeight.${key}`, message: "A required conformity rule weight is missing." });
    }
  }

  if (config.conformity.severityPp.warn > config.conformity.severityPp.critical) {
    issues.push({ parameter: "conformity.severityPp", message: "Warning severity must not exceed critical severity." });
  }
  if (config.scorecard.trafficLight.greenMinScore < config.scorecard.trafficLight.amberMinScore) {
    issues.push({ parameter: "scorecard.trafficLight", message: "Green score floor must not be below the amber score floor." });
  }

  return issues;
}

export function validateKeelConfig(value: unknown): KeelConfig {
  const parsed = configSchema.safeParse(value);
  const issues: ConfigValidationIssue[] = [];
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      issues.push({ parameter: issue.path.join("."), message: issue.message });
    }
  } else {
    issues.push(...crossCheckConfig(parsed.data));
  }
  if (issues.length > 0) throw new ConfigValidationError(issues);
  if (!parsed.success) throw new ConfigValidationError(issues);
  return parsed.data;
}

export async function loadSeedConfig(root = process.cwd()): Promise<KeelConfig> {
  const filename = path.join(root, "keel.config.yaml");
  const text = await readFile(filename, "utf8");
  return validateKeelConfig(parse(text));
}

export function validateRegistryCompleteness(config: unknown): string[] {
  const flat = flattenConfig(config);
  const registered = new Set(parameterRegistry.map((entry) => entry.key));
  const wildcardMatches = (key: string, pattern: string): boolean => {
    const escaped = pattern.split("*").map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("[^.]+");
    return new RegExp(`^${escaped}$`).test(key);
  };
  return Object.keys(flat).filter((key) => {
    if (key.startsWith("profile.")) return false;
    if (registered.has(key)) return false;
    return ![...registered].some((registeredKey) => registeredKey.includes("*") && wildcardMatches(key, registeredKey));
  });
}
