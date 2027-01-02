import { mkdir, readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { createHash, randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { loadSeedConfig, type KeelConfig } from "@/config/loader";

export interface KeelDatabaseOptions {
  filename?: string;
  dataSource?: "real" | "demo";
  seedDemo?: boolean;
}

interface MigrationFile {
  version: number;
  name: string;
  filename: string;
}

const MIGRATIONS_DIRECTORY = "src/db/migrations";

/**
 * Demo fixture instrument typing. The fixture names are synthetic; typing
 * them here lets the demo exercise the deterministic classification rules.
 */
function demoInstrumentType(name: string): string {
  const lower = name.toLowerCase();
  if (lower.includes("cash") || lower.includes("money market")) return "money_market_fund";
  if (lower.includes("diversifier") || lower.includes("bond")) return "bond_fund";
  return "other";
}

/**
 * The bucket a demo fixture position belongs in. The fixture states it
 * explicitly because the demo has no fundamentals data, so the deterministic
 * rules alone would leave every operating company unclassified.
 */
function demoBucket(position: { bucket?: string }): string {
  return position.bucket ?? "unclassified";
}

/**
 * A stable, collision-free demo ticker. Truncating the name alone made
 * "Example Company A" and "Example Company B" collide, so the trailing
 * letter is kept.
 */
function demoTicker(name: string): string {
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");
  const words = slug.split("_");
  const last = words[words.length - 1] ?? "";
  const head = slug.slice(0, 14).replace(/_+$/, "");
  return `DEMO_${head}_${last}`.toUpperCase().slice(0, 24);
}

/**
 * Discover `NNN_*.sql` migration files and return them in numeric order.
 * Refuses duplicate version numbers so two files cannot claim the same slot.
 */
async function discoverMigrations(root: string): Promise<MigrationFile[]> {
  const directory = path.join(root, MIGRATIONS_DIRECTORY);
  let entries: string[];
  try {
    entries = await readdir(directory);
  } catch {
    throw new Error(`Migrations directory not found: ${directory}`);
  }

  const migrations: MigrationFile[] = [];
  const seenVersions = new Map<number, string>();
  for (const entry of entries) {
    const match = /^(\d+)_(.+)\.sql$/.exec(entry);
    if (!match) continue;
    const version = Number.parseInt(match[1], 10);
    const duplicate = seenVersions.get(version);
    if (duplicate) {
      throw new Error(`Duplicate migration version ${version}: ${duplicate} and ${entry}.`);
    }
    seenVersions.set(version, entry);
    migrations.push({ version, name: entry.replace(/\.sql$/, ""), filename: entry });
  }

  if (migrations.length === 0) {
    throw new Error(`No migration files found in ${directory}.`);
  }

  migrations.sort((left, right) => left.version - right.version);
  return migrations;
}

export class KeelDatabase {
  readonly db: DatabaseSync;
  readonly dataSource: "real" | "demo";

  constructor(options: KeelDatabaseOptions = {}) {
    this.db = new DatabaseSync(options.filename ?? "data/keel.db");
    this.dataSource = options.dataSource ?? "real";
    // Wait for a competing writer instead of failing immediately. Two requests
    // can open the same file at once, and switching to WAL needs a brief
    // exclusive lock.
    this.db.exec("PRAGMA busy_timeout = 5000;");
    this.db.exec("PRAGMA foreign_keys = ON;");
    if (options.filename !== ":memory:") {
      this.db.exec("PRAGMA journal_mode = WAL;");
    }
  }

  close(): void {
    this.db.close();
  }

  async migrate(root = process.cwd(), checksumOnly = false): Promise<number> {
    this.db.exec("PRAGMA foreign_keys = ON;");
    this.db.exec(`CREATE TABLE IF NOT EXISTS schema_migrations (
      version INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      checksum TEXT NOT NULL,
      applied_at TEXT NOT NULL
    );`);

    const migrations = await discoverMigrations(root);
    const applied = new Map<number, string>();
    for (const row of this.db.prepare("SELECT version, checksum FROM schema_migrations").all() as Array<{
      version: number;
      checksum: string;
    }>) {
      applied.set(row.version, row.checksum);
    }

    let highest = 0;
    for (const migration of migrations) {
      const sql = await readFile(path.join(root, MIGRATIONS_DIRECTORY, migration.filename), "utf8");
      const checksum = createHash("sha256").update(sql).digest("hex");
      const existingChecksum = applied.get(migration.version);

      if (existingChecksum !== undefined) {
        if (existingChecksum !== checksum) {
          throw new Error(
            `Migration ${migration.name} checksum changed; shipped migrations must not be edited.`,
          );
        }
        highest = Math.max(highest, migration.version);
        continue;
      }

      if (!checksumOnly) {
        this.db.exec(sql);
        this.db.prepare(
          "INSERT INTO schema_migrations(version, name, checksum, applied_at) VALUES (?, ?, ?, ?)",
        ).run(migration.version, migration.name, checksum, new Date().toISOString());
      }
      highest = Math.max(highest, migration.version);
    }

    return highest;
  }

  async seedProfile(root = process.cwd(), seedConfig?: KeelConfig): Promise<number> {
    const config = seedConfig ?? await loadSeedConfig(root);
    const paramsJson = JSON.stringify(config);
    const existing = this.db.prepare("SELECT profile_version FROM policy_profiles WHERE active = 1").get();
    if (existing) {
      return (existing as { profile_version: number }).profile_version;
    }

    const now = new Date().toISOString();
    const version = config.profile.version;
    this.db.exec("BEGIN;");
    try {
      this.db.prepare(`INSERT INTO policy_profiles(
        profile_version, name, params_json, parent_version, is_preset, active, change_reason, created_at, applied_at
      ) VALUES (?, ?, ?, NULL, 1, 1, 'profile_v1_seed', ?, ?)`).run(
        version,
        config.profile.name,
        paramsJson,
        now,
        now,
      );
      const auditId = `${this.dataSource === "demo" ? "aud_demo" : "aud"}_${randomUUID()}`;
      this.db.prepare(`INSERT INTO config_audit(
        config_audit_id, profile_version, parameter_name, old_value_json, new_value_json, actor, reason, created_at
      ) VALUES (?, ?, NULL, NULL, NULL, 'preset_seed', 'Seeded validated profile v1', ?)`).run(
        auditId,
        version,
        now,
      );
      this.db.exec("COMMIT;");
    } catch (error) {
      this.db.exec("ROLLBACK;");
      throw error;
    }
    return version;
  }

  async seedDemoFixture(root = process.cwd()): Promise<void> {
    const fixtureText = await readFile(path.join(root, "fixtures/demo/demo-portfolio.json"), "utf8");
    const fixture = JSON.parse(fixtureText) as {
      provenance: { source: "demo"; datasetId: string; datasetVersion: string };
      name: string;
      accounts: Array<{
        name: string;
        positions: Array<{ name: string; weightPct: number; bucket?: string }>;
      }>;
    };
    if (fixture.provenance.source !== "demo") {
      throw new Error("Demo database refused a non-demo fixture provenance.");
    }

    const now = new Date().toISOString();
    this.db.exec("BEGIN;");
    try {
      this.db.prepare(`INSERT OR IGNORE INTO datasets(
        dataset_id, source, dataset_version, display_name, created_at, retired_at
      ) VALUES (?, 'demo', ?, ?, ?, NULL)`).run(
        fixture.provenance.datasetId,
        fixture.provenance.datasetVersion,
        fixture.name,
        now,
      );

      for (const account of fixture.accounts) {
        const accountId = `demo_${account.name.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "")}`;
        this.db.prepare(`INSERT OR IGNORE INTO accounts(
          account_id, dataset_id, label, account_type, source_ref_hash, created_at, retired_at
        ) VALUES (?, ?, ?, 'demo', NULL, ?, NULL)`).run(
          accountId,
          fixture.provenance.datasetId,
          account.name,
          now,
        );

        for (const position of account.positions) {
          const ticker = demoTicker(position.name);
          this.db.prepare(`INSERT OR IGNORE INTO instruments(
            ticker, name, instrument_type, cik, exchange, currency, themes_json, sector, created_at, updated_at
          ) VALUES (?, ?, ?, NULL, NULL, 'USD', '[]', NULL, ?, ?)`).run(
            ticker,
            position.name,
            demoInstrumentType(position.name),
            now,
            now,
          );
        }
      }

      // Demo positions and a first import, so the demo dashboard shows a real
      // conformity result on dummy data.
      const demoImportId = "imp_demo_seed";
      const totalWeight = fixture.accounts
        .flatMap((account) => account.positions)
        .reduce((sum, position) => sum + position.weightPct, 0);
      const totalValueUsdCents = 10_000_000;
      this.db.prepare(`INSERT OR IGNORE INTO imports(
        import_id, dataset_id, status, as_of_date, file_name_local, file_sha256,
        raw_file_path_local, row_count, warnings_json, diff_json, idempotency_key,
        request_hash, created_at, committed_at, snapshot_id
      ) VALUES (?, ?, 'committed', ?, NULL, ?, NULL, ?, '[]', '{}', NULL, NULL, ?, ?, NULL)`).run(
        demoImportId,
        fixture.provenance.datasetId,
        now.slice(0, 10),
        "demo-fixture",
        fixture.accounts.flatMap((account) => account.positions).length,
        now,
        now,
      );

      for (const account of fixture.accounts) {
        const accountId = `demo_${account.name.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "")}`;
        for (const position of account.positions) {
          const ticker = demoTicker(position.name);
          const marketValueUsdCents = Math.round(
            (position.weightPct / totalWeight) * totalValueUsdCents,
          );
          this.db.prepare(`INSERT OR IGNORE INTO positions(
            position_id, import_id, dataset_id, account_id, ticker, as_of_date,
            shares, price_usd_microdollars, market_value_usd_cents, cost_basis_usd_cents,
            weight_pct, source_row_number, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, NULL, ?, NULL, ?, NULL, ?)`).run(
            `pos_demo_${ticker}`,
            demoImportId,
            fixture.provenance.datasetId,
            accountId,
            ticker,
            now.slice(0, 10),
            position.weightPct,
            marketValueUsdCents,
            position.weightPct,
            now,
          );
        }
      }
      this.db.exec("COMMIT;");
    } catch (error) {
      this.db.exec("ROLLBACK;");
      throw error;
    }
  }

  /**
   * Create the demo conformity snapshot once, so the demo dashboard shows a
   * real conformity result on dummy data.
   */
  async seedDemoSnapshot(root = process.cwd()): Promise<void> {
    const existing = this.db
      .prepare("SELECT snapshot_id FROM conformity_snapshots WHERE dataset_id = 'demo-portfolio' LIMIT 1")
      .get();
    if (existing) return;

    const { classifyTicker } = await import("@/domain/conformity/classification");
    const { createSnapshotSync } = await import("@/domain/conformity/snapshot");
    const config = await loadSeedConfig(root);
    const now = new Date().toISOString();

    // The fixture states each position's bucket, because the demo has no
    // fundamentals data and the deterministic rules alone would leave every
    // operating company unclassified.
    const fixtureText = await readFile(
      path.join(root, "fixtures/demo/demo-portfolio.json"),
      "utf8",
    );
    const fixture = JSON.parse(fixtureText) as {
      accounts: Array<{
        positions: Array<{ name: string; weightPct: number; bucket?: string }>;
      }>;
    };
    const bucketByTicker = new Map<string, string>();
    for (const account of fixture.accounts) {
      for (const position of account.positions) {
        bucketByTicker.set(demoTicker(position.name), demoBucket(position));
      }
    }

    const tickers = this.db
      .prepare(
        `SELECT DISTINCT p.ticker AS ticker, i.instrument_type AS instrument_type
         FROM positions p JOIN instruments i ON i.ticker = p.ticker
         WHERE p.dataset_id = 'demo-portfolio'`,
      )
      .all() as Array<{ ticker: string; instrument_type: string | null }>;

    for (const row of tickers) {
      const decision = classifyTicker(
        { ticker: row.ticker, instrumentType: row.instrument_type },
        null,
      );
      // A deterministic rule or a registry hint wins where it applies.
      // Otherwise the fixture's stated bucket stands in for the fundamentals
      // the demo does not have, recorded as a demo override so the stored
      // method is truthful.
      const fixtureBucket = bucketByTicker.get(row.ticker);
      const usesFixture = decision.method === "unclassified" && fixtureBucket !== undefined;
      const bucket = usesFixture ? fixtureBucket : decision.bucket;
      const method = usesFixture ? "user_override" : decision.method;

      if (usesFixture) {
        this.db
          .prepare(
            `INSERT OR IGNORE INTO classification_overrides(
              override_id, dataset_id, ticker, bucket_id, reason, previous_bucket_id,
              previous_ai_bucket_id, previous_ai_confidence, remember_as_eval_label,
              effective_from, expires_at, superseded_at, created_at
            ) VALUES (?, 'demo-portfolio', ?, ?, ?, NULL, NULL, NULL, 0, ?, NULL, NULL, ?)`,
          )
          .run(
            `ovr_demo_${row.ticker}`,
            row.ticker,
            bucket,
            "Demo fixture bucket; the demo has no fundamentals data.",
            now,
            now,
          );
      }

      this.db
        .prepare(
          `INSERT OR IGNORE INTO classifications(
            classification_id, ticker, dataset_id, bucket_id, method, confidence,
            evidence_json, counter_evidence_json, model, prompt_version, ai_call_id,
            effective_from, effective_to, created_at
          ) VALUES (?, ?, 'demo-portfolio', ?, ?, NULL, ?, '[]', NULL, NULL, NULL, ?, NULL, ?)`,
        )
        .run(
          `cls_demo_${row.ticker}`,
          row.ticker,
          bucket,
          method,
          JSON.stringify(decision.evidence),
          now,
          now,
        );

      if (decision.method === "unclassified" && fixtureBucket === undefined) {
        this.db
          .prepare(
            `INSERT OR IGNORE INTO classification_review_queue(
              review_id, dataset_id, ticker, status, reason, current_bucket_id,
              ai_suggestion_bucket_id, confidence, auto_accept_threshold,
              evidence_json, counter_evidence_json, ai_call_id, created_at,
              resolved_at, resolved_by_override_id
            ) VALUES (?, 'demo-portfolio', ?, 'open', ?, 'unclassified', NULL, NULL, ?, ?, '[]', NULL, ?, NULL, NULL)`,
          )
          .run(
            `rev_demo_${row.ticker}`,
            row.ticker,
            decision.queueReason ?? "ambiguous_instrument",
            config.classification.autoAcceptConfidence,
            JSON.stringify(decision.evidence),
            now,
          );
      }
    }

    createSnapshotSync(this, {
      datasetId: "demo-portfolio",
      importId: "imp_demo_seed",
      policy: config,
      root,
    });
  }

  getActiveProfile(): { profileVersion: number; name: string; params: unknown } | null {
    const row = this.db.prepare("SELECT profile_version, name, params_json FROM policy_profiles WHERE active = 1").get() as
      | { profile_version: number; name: string; params_json: string }
      | undefined;
    return row ? { profileVersion: row.profile_version, name: row.name, params: JSON.parse(row.params_json) } : null;
  }
}

export async function openKeelDatabase(options: KeelDatabaseOptions = {}, root = process.cwd()): Promise<KeelDatabase> {
  if (options.filename && options.filename !== ":memory:" && options.filename !== "") {
    await mkdir(path.dirname(path.resolve(/* turbopackIgnore: true */ options.filename)), { recursive: true });
  } else if (!options.filename) {
    await mkdir(path.join(root, "data"), { recursive: true });
  }

  const filename =
    options.filename ??
    (options.dataSource === "demo" ? path.join(root, "data/keel-demo.db") : path.join(root, "data/keel.db"));
  const database = new KeelDatabase({ ...options, filename });
  await database.migrate(root);
  await database.seedProfile(root);
  if (options.dataSource === "demo" || options.seedDemo) {
    await database.seedDemoFixture(root);
    const tickers = database.db
      .prepare("SELECT DISTINCT ticker FROM positions WHERE dataset_id = 'demo-portfolio'")
      .all() as Array<{ ticker: string }>;
    const { seedDemoFundamentals } = await import("@/domain/fundamentals/demo");
    const now = new Date().toISOString();
    seedDemoFundamentals(
      database,
      tickers.map((row) => row.ticker),
      now.slice(0, 10),
      now,
    );
    await database.seedDemoSnapshot(root);
  }
  return database;
}
