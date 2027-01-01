export type RegistryValueType =
  | "pct"
  | "ratio"
  | "usd"
  | "days"
  | "count"
  | "score"
  | "bool"
  | "enum"
  | "list"
  | "string";

export interface RegistryParameter {
  key: string;
  type: RegistryValueType;
  defaultValue: unknown;
  unit: string;
  allowedRange?: [number, number] | readonly string[];
  description: string;
  consumers: readonly string[];
}

const pct = (key: string, defaultValue: number, description: string, min = 0, max = 100): RegistryParameter => ({
  key,
  type: "pct",
  defaultValue,
  unit: "percentage points",
  allowedRange: [min, max],
  description,
  consumers: ["conformity", "policy"],
});

export const parameterRegistry: readonly RegistryParameter[] = [
  pct("policy.fitsPreference.targetPct", 38, "Core bucket target.", 0, 100),
  pct("policy.fitsPreference.minPct", 30, "Core bucket band floor."),
  pct("policy.fitsPreference.maxPct", 45, "Core bucket band ceiling."),
  pct("policy.qualityExpensive.targetPct", 27, "Rich-multiple bucket target."),
  pct("policy.qualityExpensive.minPct", 20, "Rich-multiple bucket band floor."),
  pct("policy.qualityExpensive.maxPct", 35, "Rich-multiple bucket band ceiling."),
  pct("policy.speculativeTail.targetPct", 7, "Speculative-tail target."),
  pct("policy.speculativeTail.maxPct", 10, "Speculative-tail cap."),
  pct("policy.diversifiers.targetPct", 28, "Ballast target including cash and gold."),
  pct("policy.diversifiers.minPct", 20, "Ballast band floor."),
  pct("policy.diversifiers.maxPct", 35, "Ballast band ceiling."),
  pct("policy.cash.targetPct", 10, "Cash cushion target."),
  pct("policy.cash.minPct", 5, "Cash floor."),
  pct("policy.cash.maxPct", 15, "Cash ceiling."),
  pct("policy.singleNameCapPct", 5, "Maximum position share.", 3, 20),
  pct("policy.themeCapPct.ai_datacenter", 55, "AI/data-center theme cap.", 20, 90),
  pct("policy.minMeaningfulPositionPct", 0.5, "Minimum meaningful position.", 0, 2),
  pct("policy.unclassifiedTolerancePct", 0, "Tolerated unclassified weight.", 0, 2),
  { key: "policy.unclassifiedGraceDays", type: "days", defaultValue: 7, unit: "days", allowedRange: [0, 30], description: "Grace period before unclassified weight violates.", consumers: ["conformity"] },

  pct("conformity.ruleWeight.fitsPreferenceBand", 1, "Fits-preference band rule weight.", 0, 5),
  pct("conformity.ruleWeight.qualityExpensiveBand", 1, "Quality-expensive band rule weight.", 0, 5),
  pct("conformity.ruleWeight.diversifiersBand", 1, "Diversifiers band rule weight.", 0, 5),
  pct("conformity.ruleWeight.cashBand", 1, "Cash band rule weight.", 0, 5),
  pct("conformity.ruleWeight.speculativeTailCap", 2, "Speculative-tail cap rule weight.", 0, 5),
  pct("conformity.ruleWeight.singleNameCap", 2, "Single-name cap rule weight.", 0, 5),
  pct("conformity.ruleWeight.themeCap", 2, "Theme cap rule weight.", 0, 5),
  pct("conformity.ruleWeight.unclassifiedMax", 1, "Unclassified maximum rule weight.", 0, 5),
  pct("conformity.ruleWeight.accountConcentration", 1, "Account concentration rule weight.", 0, 5),
  pct("conformity.tolerancePp.bands", 5, "Band saturation distance.", 0.5, 10),
  pct("conformity.tolerancePp.caps", 3, "Cap saturation distance.", 0.5, 10),
  pct("conformity.severityPp.warn", 1, "Warning severity threshold.", 0.1, 10),
  pct("conformity.severityPp.critical", 3, "Critical severity threshold.", 0.1, 10),
  { key: "conformity.deductionCurve", type: "enum", defaultValue: "linear", unit: "enum", allowedRange: ["linear", "quadratic", "step"], description: "Penalty shape.", consumers: ["conformity"] },
  { key: "conformity.driftLookbackDays", type: "days", defaultValue: 30, unit: "days", allowedRange: [7, 365], description: "Default drift-attribution window.", consumers: ["conformity"] },

  { key: "classification.fitsPreferenceMaxPe", type: "ratio", defaultValue: 25, unit: "ratio", allowedRange: [5, 60], description: "Trailing P/E ceiling for fits-preference.", consumers: ["classification"] },
  { key: "classification.peCeilingMarginPct", type: "pct", defaultValue: 10, unit: "percent of the ceiling", allowedRange: [0, 50], description: "A trailing P/E within this share of the ceiling forces review regardless of model confidence.", consumers: ["classification"] },
  { key: "classification.autoAcceptConfidence", type: "ratio", defaultValue: 0.65, unit: "ratio", allowedRange: [0.5, 0.95], description: "Automatic classification confidence threshold.", consumers: ["classification"] },
  { key: "classification.overridePersistence", type: "enum", defaultValue: "until_changed", unit: "enum", allowedRange: ["until_changed", "expires"], description: "Override persistence mode.", consumers: ["classification"] },
  { key: "classification.overrideExpiryDays", type: "days", defaultValue: 365, unit: "days", allowedRange: [30, 1095], description: "Expiry period for expiring overrides.", consumers: ["classification"] },
  { key: "classification.deterministicRulesFirst", type: "bool", defaultValue: true, unit: "boolean", description: "Classify clear cases before AI.", consumers: ["classification"] },

  pct("scorecard.testWeight.debt", 20, "Debt test weight.", 0, 50),
  pct("scorecard.testWeight.cash", 20, "Cash test weight.", 0, 50),
  pct("scorecard.testWeight.roic", 20, "ROIC test weight.", 0, 50),
  pct("scorecard.testWeight.stability", 20, "Stability test weight.", 0, 50),
  pct("scorecard.testWeight.valuation", 20, "Valuation test weight.", 0, 50),
  { key: "scorecard.maxNetDebtToEbitda", type: "ratio", defaultValue: 3, unit: "ratio", allowedRange: [0.5, 6], description: "Maximum net debt to EBITDA.", consumers: ["scorecard"] },
  { key: "scorecard.minInterestCoverage", type: "ratio", defaultValue: 4, unit: "ratio", allowedRange: [1, 10], description: "Minimum interest coverage.", consumers: ["scorecard"] },
  pct("scorecard.minFcfMarginPct", 5, "Minimum FCF margin.", -10, 30),
  { key: "scorecard.minFcfConversion", type: "ratio", defaultValue: 0.7, unit: "ratio", allowedRange: [0, 1.5], description: "Minimum FCF conversion.", consumers: ["scorecard"] },
  pct("scorecard.minRoicPct", 10, "Minimum ROIC.", 0, 30),
  { key: "scorecard.maxEarningsVariability", type: "ratio", defaultValue: 0.35, unit: "ratio", allowedRange: [0.05, 1], description: "Maximum earnings variability.", consumers: ["scorecard"] },
  { key: "scorecard.maxPe", type: "ratio", defaultValue: 35, unit: "ratio", allowedRange: [10, 80], description: "Maximum P/E.", consumers: ["scorecard"] },
  pct("scorecard.maxPeHistoryPercentile", 70, "Maximum P/E history percentile.", 10, 95),
  { key: "scorecard.trafficLight.greenMinScore", type: "score", defaultValue: 70, unit: "score", allowedRange: [0, 100], description: "Green score floor.", consumers: ["scorecard"] },
  { key: "scorecard.trafficLight.amberMinScore", type: "score", defaultValue: 45, unit: "score", allowedRange: [0, 100], description: "Amber score floor.", consumers: ["scorecard"] },

  { key: "stress.betaWindowTradingDays", type: "days", defaultValue: 252, unit: "trading days", allowedRange: [60, 756], description: "Beta estimation window.", consumers: ["stress"] },
  { key: "stress.betaShrinkageToOne", type: "ratio", defaultValue: 0.5, unit: "ratio", allowedRange: [0, 1], description: "Shrinkage toward beta 1.", consumers: ["stress"] },
  pct("stress.reverseTargetLossPct", 15, "Reverse stress loss target.", 1, 50),

  { key: "actionQueue.assertivenessMode", type: "enum", defaultValue: "sized_with_funding", unit: "enum", allowedRange: ["flags_only", "sized", "sized_with_funding"], description: "Action-card assertiveness.", consumers: ["actionQueue"] },
  { key: "actionQueue.fundingSourcePreference", type: "list", defaultValue: ["cash_above_floor", "overweight_bucket", "weakest_scorecard"], unit: "ordered sources", description: "Deterministic funding-source preference.", consumers: ["actionQueue"] },
  { key: "actionQueue.minTradeUsd", type: "usd", defaultValue: 1000, unit: "USD dollars", allowedRange: [0, 50000], description: "Minimum trade suggestion.", consumers: ["actionQueue"] },
  pct("actionQueue.minTradePct", 0.25, "Minimum trade percentage.", 0, 5),
  pct("actionQueue.maxTurnoverPctPerMonth", 5, "Monthly turnover budget.", 0.5, 25),
  { key: "actionQueue.maxCardsPerWeek", type: "count", defaultValue: 3, unit: "cards", allowedRange: [1, 20], description: "Maximum attention cards per week.", consumers: ["actionQueue"] },
  { key: "actionQueue.confidenceFloor", type: "ratio", defaultValue: 0.6, unit: "ratio", allowedRange: [0.3, 0.95], description: "Minimum confidence for cards.", consumers: ["actionQueue"] },
  { key: "actionQueue.rejectionCooldownDays", type: "days", defaultValue: 30, unit: "days", allowedRange: [0, 180], description: "Rejected-card cooldown.", consumers: ["actionQueue"] },
  { key: "actionQueue.counterargumentRequired", type: "bool", defaultValue: true, unit: "boolean", description: "Require strongest counterargument.", consumers: ["actionQueue"] },
  { key: "actionQueue.sizeRoundingUsd", type: "usd", defaultValue: 100, unit: "USD dollars", allowedRange: [1, 5000], description: "Dollar amount rounding increment.", consumers: ["actionQueue"] },
  { key: "actionQueue.staleDataBlockDays.prices", type: "days", defaultValue: 1, unit: "days", allowedRange: [0, 30], description: "Price staleness block period.", consumers: ["actionQueue"] },
  { key: "actionQueue.staleDataBlockDays.positions", type: "days", defaultValue: 7, unit: "days", allowedRange: [0, 30], description: "Position staleness block period.", consumers: ["actionQueue"] },

  { key: "watchlist.requireBucketHeadroom", type: "bool", defaultValue: true, unit: "boolean", description: "Require bucket headroom.", consumers: ["watchlist"] },
  { key: "watchlist.minMarketCapUsd", type: "usd", defaultValue: 2000000000, unit: "USD dollars", allowedRange: [100000000, 100000000000], description: "Minimum market capitalization.", consumers: ["watchlist"] },
  { key: "watchlist.maxAdditionsPerWeek", type: "count", defaultValue: 3, unit: "candidates", allowedRange: [1, 20], description: "Maximum weekly lane additions.", consumers: ["watchlist"] },
  { key: "watchlist.candidateExpiryDays", type: "days", defaultValue: 90, unit: "days", allowedRange: [7, 90], description: "Candidate expiry period.", consumers: ["watchlist"] },
  pct("watchlist.entryTriggerDiscountPct", 15, "Entry-trigger discount.", 0, 50),
  pct("watchlist.maxOverlapWithHoldingsPct", 50, "Maximum holding overlap.", 0, 100),
  { key: "watchlist.reviewCadenceDays", type: "days", defaultValue: 7, unit: "days", allowedRange: [1, 90], description: "Watchlist review cadence.", consumers: ["watchlist"] },

  { key: "ai.model.primary", type: "string", defaultValue: "gemma4:31b", unit: "Ollama model", description: "Primary model.", consumers: ["ai"] },
  { key: "ai.model.fast", type: "string", defaultValue: "qwen3.5:9b", unit: "Ollama model", description: "Fast model.", consumers: ["ai"] },
  { key: "ai.model.embedder", type: "string", defaultValue: "TBD-by-evals-embedder", unit: "Ollama model", description: "Embedding model.", consumers: ["ai"] },
  { key: "ai.temperature.classification", type: "ratio", defaultValue: 0.2, unit: "ratio", allowedRange: [0, 1], description: "Classification sampling temperature.", consumers: ["ai"] },
  { key: "ai.temperature.explanation", type: "ratio", defaultValue: 0.3, unit: "ratio", allowedRange: [0, 1], description: "Explanation sampling temperature.", consumers: ["ai"] },
  { key: "ai.temperature.extraction", type: "ratio", defaultValue: 0.2, unit: "ratio", allowedRange: [0, 1], description: "Extraction sampling temperature.", consumers: ["ai"] },
  { key: "ai.temperature.scenario", type: "ratio", defaultValue: 0.3, unit: "ratio", allowedRange: [0, 1], description: "Scenario sampling temperature.", consumers: ["ai"] },
  { key: "ai.temperature.counterargument", type: "ratio", defaultValue: 0.5, unit: "ratio", allowedRange: [0, 1], description: "Counterargument sampling temperature.", consumers: ["ai"] },
  { key: "ai.contextTokens.default", type: "count", defaultValue: 32768, unit: "tokens", allowedRange: [4096, 131072], description: "Default context budget.", consumers: ["ai"] },
  { key: "ai.contextTokens.longFiling", type: "count", defaultValue: 65536, unit: "tokens", allowedRange: [4096, 131072], description: "Long-filing context budget.", consumers: ["ai"] },
  { key: "ai.promptVersion", type: "string", defaultValue: "latest", unit: "prompt version", description: "Prompt version pin.", consumers: ["ai"] },
  { key: "ai.citationRequired", type: "bool", defaultValue: true, unit: "boolean", description: "Require citations for AI claims.", consumers: ["ai"] },
  { key: "ai.confidenceFloor.classification", type: "ratio", defaultValue: 0.65, unit: "ratio", allowedRange: [0, 0.95], description: "Classification confidence floor.", consumers: ["ai"] },
  { key: "ai.confidenceFloor.explanation", type: "ratio", defaultValue: 0.6, unit: "ratio", allowedRange: [0, 0.95], description: "Explanation confidence floor.", consumers: ["ai"] },
  { key: "ai.confidenceFloor.extraction", type: "ratio", defaultValue: 0.7, unit: "ratio", allowedRange: [0, 0.95], description: "Extraction confidence floor.", consumers: ["ai"] },
  { key: "ai.confidenceFloor.scenario", type: "ratio", defaultValue: 0.6, unit: "ratio", allowedRange: [0, 0.95], description: "Scenario confidence floor.", consumers: ["ai"] },
  { key: "ai.confidenceFloor.counterargument", type: "ratio", defaultValue: 0.6, unit: "ratio", allowedRange: [0, 0.95], description: "Counterargument confidence floor.", consumers: ["ai"] },

  { key: "data.refreshCadenceDays.prices", type: "days", defaultValue: 1, unit: "days", allowedRange: [0, 30], description: "Price refresh cadence.", consumers: ["data"] },
  { key: "data.refreshCadenceDays.positions", type: "days", defaultValue: 7, unit: "days", allowedRange: [0, 30], description: "Position refresh cadence.", consumers: ["data"] },
  { key: "data.refreshCadenceDays.fundamentals", type: "days", defaultValue: 7, unit: "days", allowedRange: [0, 30], description: "Fundamental refresh cadence.", consumers: ["data"] },
  { key: "data.refreshCadenceDays.earnings", type: "days", defaultValue: 7, unit: "days", allowedRange: [0, 30], description: "Earnings refresh cadence.", consumers: ["data"] },
  { key: "data.stalenessLimitDays.prices", type: "days", defaultValue: 1, unit: "days", allowedRange: [0, 30], description: "Price staleness limit.", consumers: ["data"] },
  { key: "data.stalenessLimitDays.positions", type: "days", defaultValue: 7, unit: "days", allowedRange: [0, 30], description: "Position staleness limit.", consumers: ["data"] },
  { key: "data.stalenessLimitDays.earnings", type: "days", defaultValue: 7, unit: "days", allowedRange: [0, 30], description: "Earnings staleness limit.", consumers: ["data"] },
  { key: "data.sec.userAgent", type: "string", defaultValue: "Keel local portfolio steward (contact: local-user@example.invalid)", unit: "User-Agent", description: "Descriptive User-Agent sent to SEC EDGAR, as SEC fair access requires.", consumers: ["data"] },
  { key: "data.sec.rateLimitPerSecond", type: "ratio", defaultValue: 5, unit: "requests per second", allowedRange: [0.1, 10], description: "SEC EDGAR request rate ceiling; SEC fair access is under 10 per second.", consumers: ["data"] },
  { key: "data.sec.timeoutMs", type: "count", defaultValue: 20000, unit: "milliseconds", allowedRange: [1000, 120000], description: "SEC EDGAR request timeout.", consumers: ["data"] },
  { key: "data.priceSource", type: "enum", defaultValue: "tiingo", unit: "enum", allowedRange: ["tiingo", "stooq", "manual"], description: "Price provider.", consumers: ["data"] },
  { key: "data.portfolioSource", type: "enum", defaultValue: "real", unit: "enum", allowedRange: ["real", "demo"], description: "Portfolio data source.", consumers: ["data", "guardrails"] },
  { key: "data.backup.enabled", type: "bool", defaultValue: true, unit: "boolean", description: "Enable automatic local backups.", consumers: ["data"] },
  { key: "data.backup.cadence", type: "enum", defaultValue: "daily", unit: "enum", allowedRange: ["daily", "weekly"], description: "Backup schedule.", consumers: ["data"] },
  { key: "data.backup.keepCount", type: "count", defaultValue: 14, unit: "backups", allowedRange: [1, 90], description: "Number of backups retained.", consumers: ["data"] },
  { key: "data.backup.path", type: "string", defaultValue: "data/backups/", unit: "local path", description: "Local backup directory.", consumers: ["data"] },

  { key: "stress.presetShockPct.*", type: "pct", defaultValue: {}, unit: "percentage points", allowedRange: [-90, 100], description: "Editable scenario and theme shock library.", consumers: ["stress"] },
  { key: "stress.presetShockPct.*.*", type: "pct", defaultValue: {}, unit: "percentage points", allowedRange: [-90, 100], description: "Editable scenario and theme shock library.", consumers: ["stress"] },
  { key: "actionQueue.accountPreference.*", type: "enum", defaultValue: "roth", unit: "enum", description: "Account-location preference per account class.", consumers: ["actionQueue"] },
  { key: "watchlist.universe", type: "list", defaultValue: ["sp500", "nasdaq100"], unit: "named universes", description: "Screening universe.", consumers: ["watchlist"] },
  { key: "watchlist.lanes.*.enabled", type: "bool", defaultValue: true, unit: "boolean", description: "Lane enablement.", consumers: ["watchlist"] },
  { key: "watchlist.lanes.*.maxAdditionsPerWeek", type: "count", defaultValue: 1, unit: "candidates", allowedRange: [0, 20], description: "Per-lane addition quota.", consumers: ["watchlist"] },
  { key: "watchlist.lanes.qualityExpensive.requireEntryTrigger", type: "bool", defaultValue: true, unit: "boolean", description: "Require an entry trigger in the quality-expensive lane.", consumers: ["watchlist"] },
  { key: "watchlist.lanes.diversifiers.maxBeta", type: "ratio", defaultValue: 0.8, unit: "ratio", allowedRange: [0, 2], description: "Diversifier lane maximum beta.", consumers: ["watchlist"] },
  { key: "watchlist.lanes.diversifiers.maxCorrelationWithPortfolio", type: "ratio", defaultValue: 0.6, unit: "ratio", allowedRange: [-1, 1], description: "Diversifier lane maximum portfolio correlation.", consumers: ["watchlist"] },
  { key: "watchlist.lanes.speculativeTail.requireTailHeadroom", type: "bool", defaultValue: true, unit: "boolean", description: "Require speculative-tail headroom.", consumers: ["watchlist"] },
  { key: "watchlist.lanes.speculativeTail.requireDatedMilestone", type: "bool", defaultValue: true, unit: "boolean", description: "Require a dated speculative milestone.", consumers: ["watchlist"] },
  { key: "watchlist.qualityGates.*", type: "bool", defaultValue: true, unit: "boolean", description: "Watchlist quality gate.", consumers: ["watchlist"] },
  { key: "watchlist.valuationCeiling.*", type: "bool", defaultValue: true, unit: "boolean", description: "Watchlist valuation ceiling switch.", consumers: ["watchlist"] },
  { key: "watchlist.themeCapPct.*", type: "pct", defaultValue: 55, unit: "percentage points", allowedRange: [5, 90], description: "Theme concentration cap.", consumers: ["watchlist"] },
  { key: "watchlist.sectorCapPct.*", type: "pct", defaultValue: 0, unit: "percentage points", allowedRange: [5, 90], description: "Sector concentration cap.", consumers: ["watchlist"] },
  { key: "watchlist.removalTriggers", type: "list", defaultValue: ["quality", "valuation", "expiry"], unit: "enum list", description: "Watchlist removal triggers.", consumers: ["watchlist"] },
  { key: "watchlist.removalTriggers.*", type: "enum", defaultValue: "quality", unit: "enum", description: "Watchlist removal trigger.", consumers: ["watchlist"] },
  { key: "watchlist.entryTriggerTypes", type: "list", defaultValue: ["price", "earnings", "guidance"], unit: "enum list", description: "Entry-trigger types.", consumers: ["watchlist"] },
  { key: "conformity.ruleWeight.*", type: "pct", defaultValue: 1, unit: "ratio", allowedRange: [0, 5], description: "Conformity rule weight.", consumers: ["conformity"] },
  { key: "watchlist.lanes.fitsPreference.*", type: "bool", defaultValue: true, unit: "varies", description: "Fits-preference lane parameter.", consumers: ["watchlist"] },
  { key: "watchlist.lanes.qualityExpensive.*", type: "bool", defaultValue: true, unit: "varies", description: "Quality-expensive lane parameter.", consumers: ["watchlist"] },
  { key: "watchlist.lanes.diversifiers.*", type: "bool", defaultValue: true, unit: "varies", description: "Diversifiers lane parameter.", consumers: ["watchlist"] },
  { key: "watchlist.lanes.speculativeTail.*", type: "bool", defaultValue: true, unit: "varies", description: "Speculative-tail lane parameter.", consumers: ["watchlist"] },
  { key: "watchlist.lanes.cash.*", type: "bool", defaultValue: true, unit: "varies", description: "Cash lane parameter.", consumers: ["watchlist"] },
  { key: "ai.model.*", type: "string", defaultValue: "", unit: "Ollama model", description: "Configured model per AI role.", consumers: ["ai"] },
  { key: "ai.temperature.*", type: "ratio", defaultValue: 0.2, unit: "ratio", allowedRange: [0, 1], description: "AI sampling temperature.", consumers: ["ai"] },
  { key: "ai.contextTokens.*", type: "count", defaultValue: 32768, unit: "tokens", allowedRange: [4096, 131072], description: "AI context token budget.", consumers: ["ai"] },
  { key: "ai.promptVersion.*", type: "string", defaultValue: "latest", unit: "prompt version", description: "Pinned prompt version.", consumers: ["ai"] },
  { key: "ai.confidenceFloor.*", type: "ratio", defaultValue: 0.6, unit: "ratio", allowedRange: [0, 0.95], description: "Per-AI confidence floor.", consumers: ["ai"] },
  { key: "data.refreshCadenceDays.*", type: "days", defaultValue: 7, unit: "days", allowedRange: [0, 30], description: "Data refresh cadence.", consumers: ["data"] },
  { key: "data.stalenessLimitDays.*", type: "days", defaultValue: 7, unit: "days", allowedRange: [0, 30], description: "Data staleness limit.", consumers: ["data"] },
];

export function getRegistryParameter(key: string): RegistryParameter | undefined {
  return parameterRegistry.find((parameter) => parameter.key === key);
}
