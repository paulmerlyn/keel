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
      accounts: Array<{ name: string; positions: Array<{ name: string; weightPct: number }> }>;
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
          const ticker = `DEMO_${position.name.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "")}`.slice(0, 20).toUpperCase();
          this.db.prepare(`INSERT OR IGNORE INTO instruments(
            ticker, name, instrument_type, cik, exchange, currency, themes_json, sector, created_at, updated_at
          ) VALUES (?, ?, 'other', NULL, NULL, 'USD', '[]', NULL, ?, ?)`).run(
            ticker,
            position.name,
            now,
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
  }
  return database;
}
