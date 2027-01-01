import type { KeelDatabase } from "@/db/database";
import type { BucketId } from "./engine";
import { lookupInstrument } from "./instrument-registry";

/**
 * Classification service.
 *
 * Order of authority, strongest first:
 *   1. User override (stored with a reason, always wins).
 *   2. Deterministic instrument rule (only where instrument type alone decides).
 *   3. Registry bucket hint (a per-symbol policy choice, weaker than a rule).
 *   4. Review queue (everything else starts unclassified).
 *
 * Step 6 makes no AI-1 calls: without fundamentals data, a model would be
 * guessing from training memory and citing evidence it was never given.
 */

export interface ClassificationDecision {
  ticker: string;
  bucket: BucketId;
  method: "deterministic_rule" | "registry_hint" | "ai" | "user_override" | "unclassified";
  evidence: Array<{ claim: string; source: string }>;
  queued: boolean;
  queueReason?: "ambiguous_instrument" | "rule_conflict";
}

/**
 * Deterministic rules that fire on instrument type alone. Unknown types are
 * never guessed from the ticker.
 */
export function deterministicBucketFor(
  instrumentType: string | null,
): { bucket: BucketId; claim: string } | null {
  if (instrumentType === "money_market_fund") {
    return {
      bucket: "cash",
      claim: "Instrument type is money-market fund, which is cash-like.",
    };
  }
  if (instrumentType === "bond_fund") {
    return {
      bucket: "diversifiers",
      claim: "Instrument type is bond fund, which is ballast.",
    };
  }
  if (instrumentType === "etf_gold") {
    return {
      bucket: "diversifiers",
      claim: "Instrument type is gold exchange-traded fund, which is ballast.",
    };
  }
  return null;
}

export interface ClassificationInput {
  ticker: string;
  instrumentType: string | null;
}

/**
 * Resolve the instrument type for a ticker: the stored type when known,
 * otherwise the built-in registry. Returns null when neither knows, so the
 * holding stays unclassified rather than being guessed.
 */
export function resolveInstrumentType(
  ticker: string,
  storedType: string | null,
): { instrumentType: string | null; registryNote: string | null } {
  if (storedType && storedType !== "other") {
    return { instrumentType: storedType, registryNote: null };
  }
  const entry = lookupInstrument(ticker);
  if (entry) {
    return { instrumentType: entry.instrumentType, registryNote: entry.note };
  }
  return { instrumentType: storedType, registryNote: null };
}

export function classifyTicker(
  input: ClassificationInput,
  overrideBucket: BucketId | null,
  aiBucket: BucketId | null = null,
): ClassificationDecision {
  if (overrideBucket) {
    return {
      ticker: input.ticker,
      bucket: overrideBucket,
      method: "user_override",
      evidence: [{ claim: "A user override is in effect for this ticker.", source: "user_override" }],
      queued: false,
    };
  }

  const resolved = resolveInstrumentType(input.ticker, input.instrumentType);
  const rule = deterministicBucketFor(resolved.instrumentType);
  if (rule) {
    return {
      ticker: input.ticker,
      bucket: rule.bucket,
      method: "deterministic_rule",
      evidence: [
        { claim: rule.claim, source: "instrument_type" },
        ...(resolved.registryNote
          ? [{ claim: resolved.registryNote, source: "instrument_registry" }]
          : []),
      ],
      queued: false,
    };
  }

  // A registry bucket hint is weaker than a rule: it names a bucket for one
  // symbol without claiming the instrument type decides it.
  const hint = lookupInstrument(input.ticker)?.bucketHint;
  if (hint) {
    return {
      ticker: input.ticker,
      bucket: hint,
      method: "registry_hint",
      evidence: [
        {
          claim: `The instrument registry carries a bucket hint for ${input.ticker}: ${hint}.`,
          source: "instrument_registry",
        },
        ...(resolved.registryNote
          ? [{ claim: resolved.registryNote, source: "instrument_registry" }]
          : []),
      ],
      queued: false,
    };
  }

  // AI-1 is weaker than a rule or a hint, and stronger than the queue. Only an
  // auto-accepted AI-1 result reaches here; forced results stay unclassified.
  if (aiBucket && aiBucket !== "unclassified") {
    return {
      ticker: input.ticker,
      bucket: aiBucket,
      method: "ai",
      evidence: [
        {
          claim: "AI-1 classified this holding from computed fundamentals facts.",
          source: "ai1",
        },
      ],
      queued: false,
    };
  }

  return {
    ticker: input.ticker,
    bucket: "unclassified",
    method: "unclassified",
    evidence: [
      {
        claim: "No deterministic rule applies and no fundamentals data is available yet.",
        source: "classification_policy",
      },
    ],
    queued: true,
    queueReason: "ambiguous_instrument",
  };
}

export interface CurrentOverride {
  ticker: string;
  bucket: BucketId;
  reason: string;
}

export function currentOverrides(
  database: KeelDatabase,
  datasetId: string,
): Map<string, CurrentOverride> {
  const rows = database.db
    .prepare(
      `SELECT ticker, bucket_id, reason FROM classification_overrides
       WHERE dataset_id = ? AND superseded_at IS NULL
       ORDER BY created_at ASC`,
    )
    .all(datasetId) as Array<{ ticker: string; bucket_id: BucketId; reason: string }>;
  const map = new Map<string, CurrentOverride>();
  for (const row of rows) {
    map.set(row.ticker, { ticker: row.ticker, bucket: row.bucket_id, reason: row.reason });
  }
  return map;
}

export interface InstrumentRow {
  ticker: string;
  instrument_type: string | null;
}

export function instrumentsForDataset(
  database: KeelDatabase,
  datasetId: string,
): InstrumentRow[] {
  return database.db
    .prepare(
      `SELECT DISTINCT i.ticker AS ticker, i.instrument_type AS instrument_type
       FROM positions p
       JOIN instruments i ON i.ticker = p.ticker
       WHERE p.dataset_id = ?`,
    )
    .all(datasetId) as unknown as InstrumentRow[];
}
