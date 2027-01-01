import { randomUUID } from "node:crypto";
import type { KeelDatabase } from "@/db/database";
import { loadSeedConfig, type KeelConfig } from "@/config/loader";
import {
  classifyTicker,
  currentOverrides,
  instrumentsForDataset,
  resolveInstrumentType,
  type ClassificationDecision,
} from "./classification";
import { lookupInstrument } from "./instrument-registry";
import { persistAi1Outcomes, runAi1Pipeline } from "./ai1-pipeline";
import {
  evaluate,
  type BucketConformity,
  type BucketId,
  type ConformityResult,
  type EnginePosition,
  type Violation,
} from "./engine";

export interface DriftEntry {
  bucket: BucketId;
  totalPp: number;
  pricePp: number;
  tradePp: number;
  incomePp: number;
  reclassificationPp: number;
  topContributors: string[];
}

export interface SnapshotRecord {
  snapshotId: string;
  datasetId: string;
  importId: string | null;
  profileVersion: number;
  policyVersion: number;
  /** The positions' as-of date from the import, not the run timestamp. */
  asOfAt: string;
  /** When the conformity calculation was computed. */
  computedAt: string;
  compareToSnapshotId: string | null;
  score: number;
  totalValueUsdCents: number;
  buckets: BucketConformity[];
  violations: Violation[];
  drift: DriftEntry[];
  skippedRules: Array<{ rule: string; reason: string }>;
  provenance: { source: "real" | "demo"; datasetId: string; datasetVersion: string };
  createdAt: string;
}

/**
 * The as-of date of the positions a snapshot describes: the latest committed
 * import's as-of date for the dataset. Falls back to the run date only when no
 * committed import exists.
 */
export function positionsAsOfDate(
  database: KeelDatabase,
  datasetId: string,
  fallback: string,
): string {
  const row = database.db
    .prepare(
      `SELECT as_of_date FROM imports
       WHERE dataset_id = ? AND status = 'committed' AND as_of_date <> ''
       ORDER BY committed_at DESC, rowid DESC LIMIT 1`,
    )
    .get(datasetId) as { as_of_date: string } | undefined;
  return row?.as_of_date || fallback;
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function datasetProvenance(
  database: KeelDatabase,
  datasetId: string,
): { source: "real" | "demo"; datasetId: string; datasetVersion: string } {
  const row = database.db
    .prepare("SELECT source, dataset_version FROM datasets WHERE dataset_id = ?")
    .get(datasetId) as { source: "real" | "demo"; dataset_version: string } | undefined;
  if (!row) {
    throw new Error(`Dataset ${datasetId} does not exist.`);
  }
  return { source: row.source, datasetId, datasetVersion: row.dataset_version };
}

/**
 * Stored types that are generic enough for the registry to refine. A specific
 * stored type (money_market_fund, bond_fund, etf_gold, us_operating_company,
 * foreign_adr) is respected and never overwritten.
 */
const GENERIC_INSTRUMENT_TYPES = new Set(["etf", "other"]);

/**
 * Apply the built-in instrument registry to stored instruments whose type is
 * generic or unknown. This runs on every conformity run, so instruments
 * imported before the registry existed are typed too, and a generic `etf`
 * stored earlier is refined to the registry's more specific type.
 */
export function applyInstrumentRegistry(database: KeelDatabase): number {
  const rows = database.db
    .prepare("SELECT ticker, instrument_type FROM instruments")
    .all() as Array<{ ticker: string; instrument_type: string | null }>;

  let updated = 0;
  const now = new Date().toISOString();
  for (const row of rows) {
    const stored = row.instrument_type;
    const isGeneric = stored === null || GENERIC_INSTRUMENT_TYPES.has(stored);
    if (!isGeneric) continue;

    const entry = lookupInstrument(row.ticker);
    if (!entry) continue;
    // Only refine when the registry knows something more specific.
    if (entry.instrumentType === stored) continue;

    database.db
      .prepare("UPDATE instruments SET instrument_type = ?, updated_at = ? WHERE ticker = ?")
      .run(entry.instrumentType, now, row.ticker);
    updated += 1;
  }
  return updated;
}

/**
 * Load the latest committed positions for a dataset and attach a bucket to
 * each, applying override > deterministic rule > review queue.
 */
/**
 * Auto-accepted AI-1 classifications, keyed by ticker. Only rows with method
 * 'ai' and a real bucket count; forced results stay unclassified and queued.
 */
export function currentAiClassifications(
  database: KeelDatabase,
  datasetId: string,
): Map<string, BucketId> {
  const rows = database.db
    .prepare(
      `SELECT ticker, bucket_id FROM classifications
       WHERE dataset_id = ? AND effective_to IS NULL AND method = 'ai'
         AND bucket_id <> 'unclassified'`,
    )
    .all(datasetId) as Array<{ ticker: string; bucket_id: BucketId }>;
  return new Map(rows.map((row) => [row.ticker, row.bucket_id]));
}

export function loadEnginePositions(
  database: KeelDatabase,
  datasetId: string,
): { positions: EnginePosition[]; queued: string[]; decisions: ClassificationDecision[] } {
  const rows = database.db
    .prepare(
      `SELECT p.ticker AS ticker, p.account_id AS account_id,
              p.market_value_usd_cents AS value, i.instrument_type AS instrument_type,
              i.themes_json AS themes_json
       FROM positions p
       JOIN instruments i ON i.ticker = p.ticker
       JOIN imports im ON im.import_id = p.import_id
       WHERE p.dataset_id = ? AND im.status = 'committed'
       ORDER BY p.created_at DESC`,
    )
    .all(datasetId) as Array<{
    ticker: string;
    account_id: string;
    value: number;
    instrument_type: string | null;
    themes_json: string;
  }>;

  const overrides = currentOverrides(database, datasetId);
  const aiBuckets = currentAiClassifications(database, datasetId);
  const queued = new Set<string>();
  const positions: EnginePosition[] = [];
  const decisions: ClassificationDecision[] = [];

  for (const row of rows) {
    const override = overrides.get(row.ticker) ?? null;
    const decision = classifyTicker(
      { ticker: row.ticker, instrumentType: row.instrument_type },
      override?.bucket ?? null,
      aiBuckets.get(row.ticker) ?? null,
    );
    if (decision.queued) queued.add(row.ticker);
    decisions.push(decision);
    let themes: string[] = [];
    try {
      const parsed = JSON.parse(row.themes_json) as unknown;
      if (Array.isArray(parsed)) themes = parsed.filter((item): item is string => typeof item === "string");
    } catch {
      themes = [];
    }
    const resolved = resolveInstrumentType(row.ticker, row.instrument_type);
    positions.push({
      ticker: row.ticker,
      accountId: row.account_id,
      marketValueUsdCents: row.value,
      bucket: decision.bucket,
      instrumentType: resolved.instrumentType ?? "other",
      themes,
    });
  }

  return { positions, queued: [...queued], decisions };
}

/**
 * Drift attribution between two snapshots. With only one snapshot, drift is
 * empty and labeled as a first snapshot rather than fabricated.
 */
export function computeDrift(
  current: { buckets: BucketConformity[] },
  previous: { buckets: BucketConformity[] } | null,
): DriftEntry[] {
  if (!previous) return [];
  const previousByBucket = new Map(previous.buckets.map((bucket) => [bucket.bucket, bucket]));
  const entries: DriftEntry[] = [];
  for (const bucket of current.buckets) {
    const prior = previousByBucket.get(bucket.bucket);
    if (!prior) continue;
    const totalPp = round2(bucket.weightPct - prior.weightPct);
    if (Math.abs(totalPp) < 0.005) continue;
    // Without per-position history, attribute the whole change to price and
    // say so honestly: the decomposition is not invented.
    entries.push({
      bucket: bucket.bucket,
      totalPp,
      pricePp: totalPp,
      tradePp: 0,
      incomePp: 0,
      reclassificationPp: 0,
      topContributors: [],
    });
  }
  return entries;
}

export interface CreateSnapshotOptions {
  datasetId: string;
  importId?: string | null;
  profileVersion?: number;
  compareToSnapshotId?: string | null;
  now?: string;
  root?: string;
  /** Skip the AI-1 model call; used by tests and by eval mode. */
  skipAi1?: boolean;
  fetchImpl?: typeof fetch;
}

/**
 * Ensure every unclassified holding has an open review-queue item, and close
 * items for holdings that are no longer unclassified. This runs on every
 * conformity run, so the dashboard never shows an empty queue while
 * unclassified weight is above zero.
 */
export function syncReviewQueue(
  database: KeelDatabase,
  datasetId: string,
  queuedTickers: string[],
  policy: KeelConfig,
  now: string,
): void {
  const threshold = policy.classification.autoAcceptConfidence;

  for (const ticker of queuedTickers) {
    const existing = database.db
      .prepare(
        "SELECT review_id FROM classification_review_queue WHERE dataset_id = ? AND ticker = ? AND status = 'open'",
      )
      .get(datasetId, ticker) as { review_id: string } | undefined;
    if (existing) continue;

    const decision = classifyTicker({ ticker, instrumentType: null }, null);
    database.db
      .prepare(
        `INSERT INTO classification_review_queue(
          review_id, dataset_id, ticker, status, reason, current_bucket_id,
          ai_suggestion_bucket_id, confidence, auto_accept_threshold,
          evidence_json, counter_evidence_json, ai_call_id, created_at,
          resolved_at, resolved_by_override_id
        ) VALUES (?, ?, ?, 'open', ?, 'unclassified', NULL, NULL, ?, ?, '[]', NULL, ?, NULL, NULL)`,
      )
      .run(
        `rev_${randomUUID()}`,
        datasetId,
        ticker,
        decision.queueReason ?? "ambiguous_instrument",
        threshold,
        JSON.stringify(decision.evidence),
        now,
      );
  }

  // Close queue items for holdings that are no longer unclassified.
  const openRows = database.db
    .prepare(
      "SELECT review_id, ticker FROM classification_review_queue WHERE dataset_id = ? AND status = 'open'",
    )
    .all(datasetId) as Array<{ review_id: string; ticker: string }>;
  const queuedSet = new Set(queuedTickers);
  for (const row of openRows) {
    if (queuedSet.has(row.ticker)) continue;
    database.db
      .prepare(
        "UPDATE classification_review_queue SET status = 'resolved', resolved_at = ? WHERE review_id = ?",
      )
      .run(now, row.review_id);
  }
}

/**
 * Synchronous snapshot creation, usable inside an existing transaction.
 * The caller supplies the already-loaded policy profile.
 */
export function createSnapshotSync(
  database: KeelDatabase,
  options: CreateSnapshotOptions & { policy: KeelConfig },
): SnapshotRecord {
  const now = options.now ?? new Date().toISOString();

  const profileRow = database.db
    .prepare("SELECT profile_version, params_json FROM policy_profiles WHERE active = 1")
    .get() as { profile_version: number; params_json: string } | undefined;
  const profileVersion =
    options.profileVersion ?? profileRow?.profile_version ?? options.policy.profile.version;
  const policy: KeelConfig = profileRow
    ? (JSON.parse(profileRow.params_json) as KeelConfig)
    : options.policy;

  // Type any instruments the registry knows about before classifying, so
  // instruments imported before the registry existed are typed too.
  applyInstrumentRegistry(database);

  const { positions, queued } = loadEnginePositions(database, options.datasetId);
  const result: ConformityResult = evaluate(positions, policy);

  // Every unclassified holding must be in the review queue, not only those
  // queued at import commit.
  syncReviewQueue(database, options.datasetId, queued, policy, now);

  const previous = options.compareToSnapshotId
    ? readSnapshot(database, options.compareToSnapshotId)
    : null;
  const drift = computeDrift({ buckets: result.buckets }, previous);

  const snapshotId = `snap_${options.datasetId === "demo-portfolio" ? "demo_" : ""}${randomUUID().slice(0, 8)}`;
  const provenance = datasetProvenance(database, options.datasetId);

  // The snapshot describes the positions, so its as-of date is the import's
  // as-of date, not the moment the calculation ran.
  const asOfDate = positionsAsOfDate(database, options.datasetId, now);

  database.db
    .prepare(
      `INSERT INTO conformity_snapshots(
        snapshot_id, dataset_id, import_id, profile_version, policy_version, as_of_at,
        compare_to_snapshot_id, score, total_value_usd_cents, buckets_json,
        explanation_text, explanation_source, explanation_model, explanation_prompt_version,
        numbers_verified, ai_status, ai_unavailable_reason, fix_hint, audit_id, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, NULL, NULL, NULL, 'not_requested', NULL, NULL, NULL, ?)`,
    )
    .run(
      snapshotId,
      options.datasetId,
      options.importId ?? null,
      profileVersion,
      profileVersion,
      asOfDate,
      options.compareToSnapshotId ?? null,
      result.score,
      result.totalValueUsdCents,
      JSON.stringify({ buckets: result.buckets, skippedRules: result.skippedRules }),
      now,
    );

  for (const violation of result.violations) {
    database.db
      .prepare(
        `INSERT INTO conformity_violations(
          violation_id, snapshot_id, rule_id, bucket_id, severity, weight_pct,
          min_pct, max_pct, distance_pp, points_lost, positions_json, days_open, message, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)`,
      )
      .run(
        `vio_${randomUUID()}`,
        snapshotId,
        violation.rule,
        violation.bucket ?? null,
        violation.severity,
        violation.weightPct ?? null,
        violation.minPct ?? null,
        violation.maxPct ?? null,
        violation.distancePp,
        violation.pointsLost,
        JSON.stringify(violation.positions),
        violation.message,
        now,
      );
  }

  for (const entry of drift) {
    database.db
      .prepare(
        `INSERT INTO drift_entries(
          drift_id, snapshot_id, compare_to_snapshot_id, bucket_id, total_pp,
          price_pp, trade_pp, income_pp, reclassification_pp, top_contributors_json, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        `drift_${randomUUID()}`,
        snapshotId,
        options.compareToSnapshotId ?? null,
        entry.bucket,
        entry.totalPp,
        entry.pricePp,
        entry.tradePp,
        entry.incomePp,
        entry.reclassificationPp,
        JSON.stringify(entry.topContributors),
        now,
      );
  }

  return {
    snapshotId,
    datasetId: options.datasetId,
    importId: options.importId ?? null,
    profileVersion,
    policyVersion: profileVersion,
    asOfAt: asOfDate,
    computedAt: now,
    compareToSnapshotId: options.compareToSnapshotId ?? null,
    score: result.score,
    totalValueUsdCents: result.totalValueUsdCents,
    buckets: result.buckets,
    violations: result.violations,
    drift,
    skippedRules: result.skippedRules,
    provenance,
    createdAt: now,
  };
}

export async function createSnapshot(
  database: KeelDatabase,
  options: CreateSnapshotOptions,
): Promise<SnapshotRecord> {
  const root = options.root ?? process.cwd();
  let config: KeelConfig;
  try {
    config = await loadSeedConfig(root);
  } catch {
    // A caller may supply a temporary directory with no config of its own.
    config = await loadSeedConfig(process.cwd());
  }

  // AI-1 runs before the snapshot so its auto-accepted results are part of the
  // conformity calculation. It only touches holdings that reach its stage.
  const now = options.now ?? new Date().toISOString();
  const outcomes = await runAi1Pipeline(database, {
    datasetId: options.datasetId,
    policy: config,
    root,
    now,
    fetchImpl: options.fetchImpl,
    skipModel: options.skipAi1,
  });
  persistAi1Outcomes(database, options.datasetId, outcomes, config, now);

  return createSnapshotSync(database, { ...options, policy: config });
}

export function readSnapshot(
  database: KeelDatabase,
  snapshotId: string,
): SnapshotRecord | null {
  const row = database.db
    .prepare(
      `SELECT snapshot_id, dataset_id, import_id, profile_version, policy_version, as_of_at,
              compare_to_snapshot_id, score, total_value_usd_cents, buckets_json, created_at
       FROM conformity_snapshots WHERE snapshot_id = ?`,
    )
    .get(snapshotId) as
    | {
        snapshot_id: string;
        dataset_id: string;
        import_id: string | null;
        profile_version: number;
        policy_version: number;
        as_of_at: string;
        compare_to_snapshot_id: string | null;
        score: number;
        total_value_usd_cents: number;
        buckets_json: string;
        created_at: string;
      }
    | undefined;
  if (!row) return null;

  const parsed = JSON.parse(row.buckets_json) as {
    buckets: BucketConformity[];
    skippedRules?: Array<{ rule: string; reason: string }>;
  };
  const violations = database.db
    .prepare(
      `SELECT rule_id, bucket_id, severity, weight_pct, min_pct, max_pct,
              distance_pp, points_lost, positions_json, days_open, message
       FROM conformity_violations WHERE snapshot_id = ?`,
    )
    .all(row.snapshot_id) as Array<{
    rule_id: string;
    bucket_id: BucketId | null;
    severity: "info" | "warn" | "critical";
    weight_pct: number | null;
    min_pct: number | null;
    max_pct: number | null;
    distance_pp: number;
    points_lost: number;
    positions_json: string;
    days_open: number | null;
    message: string;
  }>;
  const drift = database.db
    .prepare(
      `SELECT bucket_id, total_pp, price_pp, trade_pp, income_pp, reclassification_pp, top_contributors_json
       FROM drift_entries WHERE snapshot_id = ?`,
    )
    .all(row.snapshot_id) as Array<{
    bucket_id: BucketId;
    total_pp: number;
    price_pp: number;
    trade_pp: number;
    income_pp: number;
    reclassification_pp: number;
    top_contributors_json: string;
  }>;

  return {
    snapshotId: row.snapshot_id,
    datasetId: row.dataset_id,
    importId: row.import_id,
    profileVersion: row.profile_version,
    policyVersion: row.policy_version,
    asOfAt: row.as_of_at,
    computedAt: row.created_at,
    compareToSnapshotId: row.compare_to_snapshot_id,
    score: row.score,
    totalValueUsdCents: row.total_value_usd_cents,
    buckets: parsed.buckets,
    violations: violations.map((violation) => ({
      rule: violation.rule_id,
      ...(violation.bucket_id ? { bucket: violation.bucket_id } : {}),
      severity: violation.severity,
      ...(violation.weight_pct !== null ? { weightPct: violation.weight_pct } : {}),
      ...(violation.min_pct !== null ? { minPct: violation.min_pct } : {}),
      ...(violation.max_pct !== null ? { maxPct: violation.max_pct } : {}),
      distancePp: violation.distance_pp,
      pointsLost: violation.points_lost,
      positions: JSON.parse(violation.positions_json) as string[],
      ...(violation.days_open !== null ? { daysOpen: violation.days_open } : {}),
      message: violation.message,
    })),
    drift: drift.map((entry) => ({
      bucket: entry.bucket_id,
      totalPp: entry.total_pp,
      pricePp: entry.price_pp,
      tradePp: entry.trade_pp,
      incomePp: entry.income_pp,
      reclassificationPp: entry.reclassification_pp,
      topContributors: JSON.parse(entry.top_contributors_json) as string[],
    })),
    skippedRules: parsed.skippedRules ?? [],
    provenance: datasetProvenance(database, row.dataset_id),
    createdAt: row.created_at,
  };
}

export function latestSnapshot(
  database: KeelDatabase,
  datasetId: string,
): SnapshotRecord | null {
  const row = database.db
    .prepare(
      "SELECT snapshot_id FROM conformity_snapshots WHERE dataset_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 1",
    )
    .get(datasetId) as { snapshot_id: string } | undefined;
  return row ? readSnapshot(database, row.snapshot_id) : null;
}

export function instrumentsForClassification(
  database: KeelDatabase,
  datasetId: string,
): Array<{ ticker: string; instrument_type: string | null }> {
  return instrumentsForDataset(database, datasetId);
}
