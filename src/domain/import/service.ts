import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import type { KeelDatabase } from "@/db/database";
import { loadSeedConfig, type KeelConfig } from "@/config/loader";
import { createSnapshotSync } from "@/domain/conformity/snapshot";
import { classifyTicker, currentOverrides } from "@/domain/conformity/classification";
import {
  parsePositionsCsv,
  weightPctFor,
  type ImportWarning,
  type ParsedImport,
} from "./parser";

export interface ImportPreviewAccount {
  accountRef: string;
  label: string | null;
  accountType: string | null;
  needsMapping: boolean;
  maskedAccountNumber: string;
  positionCount: number;
  totalValueUsdCents: number;
  topSymbols: string[];
}

export interface ImportDiff {
  new: string[];
  changed: string[];
  closed: string[];
  unchangedCount: number;
}

export interface ImportPreview {
  importId: string;
  status: "preview" | "committed" | "rejected";
  asOf: string | null;
  asOfGuess: string | null;
  provenance: { source: "real" | "demo"; datasetId: string; datasetVersion: string };
  accounts: ImportPreviewAccount[];
  diff: ImportDiff;
  warnings: ImportWarning[];
  positionCount: number;
  totalValueUsdCents: number;
  createdAt: string;
}

export interface ImportCommitResult {
  importId: string;
  status: "committed";
  snapshotId: string | null;
  datasetId: string;
  provenance: { source: "real" | "demo"; datasetId: string; datasetVersion: string };
  asOf: string;
  positionsStored: number;
  classificationsQueued: string[];
  aiStatus: "available" | "unavailable" | "not_requested" | "degraded";
  aiUnavailableReason: string | null;
  fixHint: string | null;
  auditId: string;
}

export interface AccountMappingInput {
  accountRef: string;
  label: string;
  accountType: string;
}

export class ImportServiceError extends Error {
  code: string;
  status: number;
  details: Record<string, unknown>;
  constructor(code: string, message: string, status: number, details: Record<string, unknown> = {}) {
    super(message);
    this.name = "ImportServiceError";
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

const DEMO_DATASET_ID = "demo-portfolio";
const DEMO_DATASET_VERSION = "1";

/**
 * The real dataset identifier is local configuration, never a build-time
 * constant: a non-local deployment serves demo data only, so a real dataset
 * id must not be baked into the built artifact.
 */
export function resolveDatasetId(source: "real" | "demo"): string | null {
  if (source === "demo") return DEMO_DATASET_ID;
  const configured = process.env.KEEL_DATASET_ID;
  return typeof configured === "string" && configured.trim() !== "" ? configured.trim() : null;
}

function datasetFor(source: "real" | "demo"): { datasetId: string; datasetVersion: string } {
  const resolved = resolveDatasetId(source);
  if (resolved === null) {
    throw new ImportServiceError(
      "DATASET_ID_MISSING",
      "A local dataset identifier is required before a real import can be previewed.",
      503,
    );
  }
  return { datasetId: resolved, datasetVersion: DEMO_DATASET_VERSION };
}

function importsDirectory(root: string): string {
  return path.join(root, "data", "imports");
}

/**
 * Load the seed config from the given root, falling back to the repository
 * root when a caller (such as a test) supplies a temporary directory that has
 * no config file of its own.
 */
async function loadSeedConfigWithFallback(root: string): Promise<KeelConfig> {
  try {
    return await loadSeedConfig(root);
  } catch {
    return loadSeedConfig(process.cwd());
  }
}

function rawFilePath(root: string, importId: string): string {
  return path.join(importsDirectory(root), `${importId}.raw`);
}

function nextImportId(database: KeelDatabase, source: "real" | "demo"): string {
  const prefix = source === "demo" ? "imp_demo_" : "imp_";
  const row = database.db
    .prepare("SELECT COUNT(*) AS count FROM imports WHERE import_id LIKE ?")
    .get(`${prefix}%`) as { count: number };
  return `${prefix}${String(row.count + 1).padStart(3, "0")}`;
}

function ensureDataset(
  database: KeelDatabase,
  source: "real" | "demo",
  datasetId: string,
  datasetVersion: string,
  now: string,
): void {
  database.db
    .prepare(
      `INSERT OR IGNORE INTO datasets(
        dataset_id, source, dataset_version, display_name, created_at, retired_at
      ) VALUES (?, ?, ?, ?, ?, NULL)`,
    )
    .run(
      datasetId,
      source,
      datasetVersion,
      source === "demo" ? "Demo data" : "Local portfolio",
      now,
    );
}

function latestCommittedTickers(database: KeelDatabase, datasetId: string): Map<string, number> {
  const rows = database.db
    .prepare(
      `SELECT p.ticker AS ticker, p.market_value_usd_cents AS value
       FROM positions p
       JOIN imports i ON i.import_id = p.import_id
       WHERE p.dataset_id = ? AND i.status = 'committed'
       ORDER BY i.committed_at DESC`,
    )
    .all(datasetId) as Array<{ ticker: string; value: number }>;
  const map = new Map<string, number>();
  for (const row of rows) {
    if (!map.has(row.ticker)) map.set(row.ticker, row.value);
  }
  return map;
}

function computeDiff(parsed: ParsedImport, previous: Map<string, number>): ImportDiff {
  const current = new Map<string, number>();
  for (const position of parsed.positions) {
    current.set(position.ticker, (current.get(position.ticker) ?? 0) + position.marketValueUsdCents);
  }

  const added: string[] = [];
  const changed: string[] = [];
  let unchangedCount = 0;
  for (const [ticker, value] of current) {
    const prior = previous.get(ticker);
    if (prior === undefined) added.push(ticker);
    else if (prior !== value) changed.push(ticker);
    else unchangedCount += 1;
  }
  const closed = [...previous.keys()].filter((ticker) => !current.has(ticker));

  return {
    new: added.sort(),
    changed: changed.sort(),
    closed: closed.sort(),
    unchangedCount,
  };
}

function existingAccountLabels(
  database: KeelDatabase,
  datasetId: string,
): Map<string, { label: string; accountType: string }> {
  const rows = database.db
    .prepare("SELECT source_ref_hash, label, account_type FROM accounts WHERE dataset_id = ? AND source_ref_hash IS NOT NULL")
    .all(datasetId) as Array<{ source_ref_hash: string; label: string; account_type: string }>;
  const map = new Map<string, { label: string; accountType: string }>();
  for (const row of rows) {
    map.set(row.source_ref_hash, { label: row.label, accountType: row.account_type });
  }
  return map;
}

export interface PreviewInput {
  csvText: string;
  fileName: string;
  source: "real" | "demo";
  asOf?: string | null;
  accountMappings?: AccountMappingInput[];
  salt: string;
  root: string;
  now?: string;
}

export async function previewImport(
  database: KeelDatabase,
  input: PreviewInput,
): Promise<ImportPreview> {
  const now = input.now ?? new Date().toISOString();
  const { datasetId, datasetVersion } = datasetFor(input.source);
  const fileSha256 = createHash("sha256").update(input.csvText).digest("hex");

  const existing = database.db
    .prepare(
      "SELECT import_id, status, as_of_date, created_at FROM imports WHERE dataset_id = ? AND file_sha256 = ? AND status = 'committed'",
    )
    .get(datasetId, fileSha256) as
    | { import_id: string; status: string; as_of_date: string; created_at: string }
    | undefined;

  if (existing) {
    throw new ImportServiceError(
      "ALREADY_IMPORTED",
      "This file was already imported; nothing was duplicated.",
      409,
      { importId: existing.import_id, asOf: existing.as_of_date },
    );
  }

  const parsed = parsePositionsCsv(input.csvText, { salt: input.salt, source: input.source });
  const previous = latestCommittedTickers(database, datasetId);
  const diff = computeDiff(parsed, previous);
  const knownAccounts = existingAccountLabels(database, datasetId);
  const mappingByRef = new Map(
    (input.accountMappings ?? []).map((mapping) => [mapping.accountRef, mapping]),
  );

  const accounts: ImportPreviewAccount[] = parsed.accounts.map((account) => {
    const known = knownAccounts.get(account.sourceRefHash);
    const supplied = mappingByRef.get(account.accountRef);
    const label = supplied?.label ?? known?.label ?? null;
    const accountType = supplied?.accountType ?? known?.accountType ?? null;
    return {
      accountRef: account.accountRef,
      label,
      accountType,
      needsMapping: label === null || accountType === null,
      maskedAccountNumber: account.maskedAccountNumber,
      positionCount: account.positionCount,
      totalValueUsdCents: account.totalValueUsdCents,
      topSymbols: account.topSymbols,
    };
  });

  const importId = nextImportId(database, input.source);
  ensureDataset(database, input.source, datasetId, datasetVersion, now);

  await mkdir(importsDirectory(input.root), { recursive: true });
  await writeFile(rawFilePath(input.root, importId), input.csvText, "utf8");

  database.db
    .prepare(
      `INSERT INTO imports(
        import_id, dataset_id, status, as_of_date, file_name_local, file_sha256,
        raw_file_path_local, row_count, warnings_json, diff_json, idempotency_key,
        request_hash, created_at, committed_at, snapshot_id
      ) VALUES (?, ?, 'preview', ?, ?, ?, ?, ?, ?, ?, NULL, NULL, ?, NULL, NULL)`,
    )
    .run(
      importId,
      datasetId,
      input.asOf ?? "",
      input.fileName,
      fileSha256,
      rawFilePath(input.root, importId),
      parsed.rowCount,
      JSON.stringify(parsed.warnings),
      JSON.stringify(diff),
      now,
    );

  return {
    importId,
    status: "preview",
    asOf: input.asOf ?? null,
    asOfGuess: input.asOf ? null : now.slice(0, 10),
    provenance: { source: input.source, datasetId, datasetVersion },
    accounts,
    diff,
    warnings: parsed.warnings,
    positionCount: parsed.positions.length,
    totalValueUsdCents: parsed.totalValueUsdCents,
    createdAt: now,
  };
}

export interface CommitInput {
  importId: string;
  asOf?: string | null;
  accountMappings?: AccountMappingInput[];
  salt: string;
  root: string;
  now?: string;
}

export async function commitImport(
  database: KeelDatabase,
  input: CommitInput,
): Promise<ImportCommitResult> {
  const now = input.now ?? new Date().toISOString();
  const row = database.db
    .prepare(
      `SELECT import_id, dataset_id, status, as_of_date, file_sha256, raw_file_path_local, row_count
       FROM imports WHERE import_id = ?`,
    )
    .get(input.importId) as
    | {
        import_id: string;
        dataset_id: string;
        status: string;
        as_of_date: string;
        file_sha256: string;
        raw_file_path_local: string;
        row_count: number;
      }
    | undefined;

  if (!row) {
    throw new ImportServiceError("NOT_FOUND", "No such import exists.", 404);
  }
  if (row.status === "committed") {
    throw new ImportServiceError(
      "CONFLICT",
      "This import was already committed with different contents.",
      409,
    );
  }

  const dataset = database.db
    .prepare("SELECT source, dataset_version FROM datasets WHERE dataset_id = ?")
    .get(row.dataset_id) as { source: "real" | "demo"; dataset_version: string } | undefined;
  if (!dataset) {
    throw new ImportServiceError("NOT_FOUND", "The import dataset no longer exists.", 404);
  }

  const asOf = input.asOf ?? (row.as_of_date || null);
  if (!asOf) {
    throw new ImportServiceError(
      "AS_OF_REQUIRED",
      "The as-of date must be confirmed before the import can be committed.",
      422,
      { fields: [{ parameter: "asOf", message: "Confirm the as-of date." }] },
    );
  }

  const csvText = await readFile(row.raw_file_path_local, "utf8");
  const parsed = parsePositionsCsv(csvText, { salt: input.salt, source: dataset.source });

  const knownAccounts = existingAccountLabels(database, row.dataset_id);
  const mappingByRef = new Map(
    (input.accountMappings ?? []).map((mapping) => [mapping.accountRef, mapping]),
  );

  const unresolved: string[] = [];
  const accountPlan = parsed.accounts.map((account) => {
    const known = knownAccounts.get(account.sourceRefHash);
    const supplied = mappingByRef.get(account.accountRef);
    const label = supplied?.label ?? known?.label ?? null;
    const accountType = supplied?.accountType ?? known?.accountType ?? null;
    if (label === null || accountType === null) unresolved.push(account.accountRef);
    return { account, label, accountType };
  });

  if (unresolved.length > 0) {
    throw new ImportServiceError(
      "ACCOUNT_MAPPING_REQUIRED",
      "Every account needs a label and type before the import can be committed.",
      422,
      { fields: unresolved.map((accountRef) => ({ parameter: "accountMappings", accountRef })) },
    );
  }

  const totalValue = parsed.totalValueUsdCents;
  const auditId = `${dataset.source === "demo" ? "aud_demo" : "aud"}_${randomUUID()}`;
  let snapshotId: string | null = null;
  const queuedTickers: string[] = [];
  const seedConfig = await loadSeedConfigWithFallback(input.root);
  const autoAcceptThreshold = seedConfig.classification.autoAcceptConfidence;

  database.db.exec("BEGIN;");
  try {
    for (const plan of accountPlan) {
      const accountId = `acct_${plan.account.sourceRefHash.slice(0, 16)}`;
      database.db
        .prepare(
          `INSERT OR IGNORE INTO accounts(
            account_id, dataset_id, label, account_type, source_ref_hash, created_at, retired_at
          ) VALUES (?, ?, ?, ?, ?, ?, NULL)`,
        )
        .run(
          accountId,
          row.dataset_id,
          plan.label,
          plan.accountType,
          plan.account.sourceRefHash,
          now,
        );
    }

    for (const position of parsed.positions) {
      database.db
        .prepare(
          `INSERT OR IGNORE INTO instruments(
            ticker, name, instrument_type, cik, exchange, currency, themes_json, sector, created_at, updated_at
          ) VALUES (?, ?, 'other', NULL, NULL, 'USD', '[]', NULL, ?, ?)`,
        )
        .run(position.ticker, position.investmentName, now, now);
    }

    for (const position of parsed.positions) {
      const account = parsed.accounts.find((candidate) => candidate.accountRef === position.accountRef);
      if (!account) continue;
      const accountId = `acct_${account.sourceRefHash.slice(0, 16)}`;
      database.db
        .prepare(
          `INSERT OR IGNORE INTO positions(
            position_id, import_id, dataset_id, account_id, ticker, as_of_date,
            shares, price_usd_microdollars, market_value_usd_cents, cost_basis_usd_cents,
            weight_pct, source_row_number, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?)`,
        )
        .run(
          `pos_${randomUUID()}`,
          row.import_id,
          row.dataset_id,
          accountId,
          position.ticker,
          asOf,
          position.shares,
          position.priceUsdMicrodollars,
          position.marketValueUsdCents,
          weightPctFor(position.marketValueUsdCents, totalValue),
          position.sourceRowNumber,
          now,
        );
    }

    // Classify every imported ticker: override > deterministic rule > queue.
    const overrides = currentOverrides(database, row.dataset_id);
    const tickers = [...new Set(parsed.positions.map((position) => position.ticker))];
    for (const ticker of tickers) {
      const instrument = database.db
        .prepare("SELECT instrument_type FROM instruments WHERE ticker = ?")
        .get(ticker) as { instrument_type: string | null } | undefined;
      const decision = classifyTicker(
        { ticker, instrumentType: instrument?.instrument_type ?? null },
        overrides.get(ticker)?.bucket ?? null,
      );

      database.db
        .prepare(
          `UPDATE classifications SET effective_to = ?
           WHERE dataset_id = ? AND ticker = ? AND effective_to IS NULL`,
        )
        .run(now, row.dataset_id, ticker);

      database.db
        .prepare(
          `INSERT INTO classifications(
            classification_id, ticker, dataset_id, bucket_id, method, confidence,
            evidence_json, counter_evidence_json, model, prompt_version, ai_call_id,
            effective_from, effective_to, created_at
          ) VALUES (?, ?, ?, ?, ?, NULL, ?, '[]', NULL, NULL, NULL, ?, NULL, ?)`,
        )
        .run(
          `cls_${randomUUID()}`,
          ticker,
          row.dataset_id,
          decision.bucket,
          decision.method,
          JSON.stringify(decision.evidence),
          now,
          now,
        );

      if (decision.queued) {
        queuedTickers.push(ticker);
        const existingQueue = database.db
          .prepare(
            "SELECT review_id FROM classification_review_queue WHERE dataset_id = ? AND ticker = ? AND status = 'open'",
          )
          .get(row.dataset_id, ticker) as { review_id: string } | undefined;
        if (!existingQueue) {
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
              row.dataset_id,
              ticker,
              decision.queueReason ?? "ambiguous_instrument",
              autoAcceptThreshold,
              JSON.stringify(decision.evidence),
              now,
            );
        }
      }
    }

    database.db
      .prepare(
        `UPDATE imports SET status = 'committed', as_of_date = ?, committed_at = ?, snapshot_id = NULL
         WHERE import_id = ?`,
      )
      .run(asOf, now, row.import_id);

    database.db
      .prepare(
        `INSERT INTO audit_log(
          audit_id, event_type, dataset_id, actor, entity_type, entity_id, summary, details_json, idempotency_key, created_at
        ) VALUES (?, 'import_committed', ?, 'local_user', 'import', ?, ?, ?, NULL, ?)`,
      )
      .run(
        auditId,
        row.dataset_id,
        row.import_id,
        `Committed import ${row.import_id} with ${parsed.positions.length} positions.`,
        JSON.stringify({ positionsStored: parsed.positions.length, asOf }),
        now,
      );

    // Create the conformity snapshot in the same transaction, so an import
    // and its first conformity result are committed together.
    const snapshot = createSnapshotSync(database, {
      datasetId: row.dataset_id,
      importId: row.import_id,
      now,
      policy: seedConfig,
    });
    snapshotId = snapshot.snapshotId;

    database.db
      .prepare("UPDATE imports SET snapshot_id = ? WHERE import_id = ?")
      .run(snapshotId, row.import_id);

    database.db.exec("COMMIT;");
  } catch (error) {
    database.db.exec("ROLLBACK;");
    throw error;
  }

  return {
    importId: row.import_id,
    status: "committed",
    snapshotId,
    datasetId: row.dataset_id,
    provenance: {
      source: dataset.source,
      datasetId: row.dataset_id,
      datasetVersion: dataset.dataset_version,
    },
    asOf,
    positionsStored: parsed.positions.length,
    classificationsQueued: queuedTickers,
    aiStatus: "not_requested",
    aiUnavailableReason: null,
    fixHint: null,
    auditId,
  };
}
