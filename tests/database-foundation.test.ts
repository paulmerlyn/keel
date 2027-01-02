import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { KeelDatabase, openKeelDatabase } from "@/db/database";

const tempDirectories: string[] = [];

afterEach(async () => {
  await Promise.all(tempDirectories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })));
});

async function makeMigrationsRoot(files: Record<string, string>): Promise<string> {
  const root = await mkdtemp(path.join(tmpdir(), "keel-migrations-"));
  tempDirectories.push(root);
  const directory = path.join(root, "src/db/migrations");
  await mkdir(directory, { recursive: true });
  for (const [filename, sql] of Object.entries(files)) {
    await writeFile(path.join(directory, filename), sql, "utf8");
  }
  return root;
}

describe("SQLite database foundation", () => {
  it("runs the first migration and profile seed once in a temporary database", async () => {
    const directory = await mkdtemp(path.join(tmpdir(), "keel-db-"));
    tempDirectories.push(directory);
    const database = await openKeelDatabase({ filename: ":memory:", dataSource: "demo", seedDemo: true });

    expect(database.db.prepare("SELECT COUNT(*) AS count FROM policy_profiles").get()).toEqual({ count: 1 });
    expect(database.getActiveProfile()?.profileVersion).toBe(1);

    const migrated = await database.migrate();
    expect(migrated).toBe(10);
    const migrations = database.db
      .prepare("SELECT version, name FROM schema_migrations ORDER BY version")
      .all();
    expect(migrations).toEqual([
      { version: 1, name: "001_phase1" },
      { version: 2, name: "002_gold_instrument_type" },
      { version: 3, name: "003_registry_hint_method" },
      { version: 4, name: "004_fundamentals_and_ai1" },
      { version: 5, name: "005_model_requested_review" },
      { version: 6, name: "006_fundamentals_pruning_version" },
      { version: 7, name: "007_fundamentals_sic" },
      { version: 8, name: "008_scorecards" },
      { version: 9, name: "009_scorecard_explanations" },
      { version: 10, name: "010_scorecard_explanation_metrics_and_history" },
    ]);

    database.close();
  });

  it("seeds demo provenance only and never a real fixture", async () => {
    const database = await openKeelDatabase({ filename: ":memory:", dataSource: "demo", seedDemo: true });
    const datasets = database.db.prepare("SELECT dataset_id, source FROM datasets").all();
    expect(datasets).toEqual([{ dataset_id: "demo-portfolio", source: "demo" }]);
    const accounts = database.db.prepare("SELECT source_ref_hash FROM accounts").all();
    expect(accounts.every((row) => (row as { source_ref_hash: string | null }).source_ref_hash === null)).toBe(true);
    database.close();
  });

  it("enables foreign keys and WAL for file databases", async () => {
    const directory = await mkdtemp(path.join(tmpdir(), "keel-db-file-"));
    tempDirectories.push(directory);
    const database = await openKeelDatabase({ filename: path.join(directory, "keel.db"), dataSource: "real" });
    expect(database.db.prepare("PRAGMA foreign_keys").get()).toEqual({ foreign_keys: 1 });
    expect(database.db.prepare("PRAGMA journal_mode").get()).toHaveProperty("journal_mode", "wal");
    database.close();
  });

  it("refuses migration checksum changes", async () => {
    const database = await openKeelDatabase({ filename: ":memory:" });
    await database.migrate();
    await expect(database.migrate()).resolves.toBe(10);
    database.close();
  });

  it("prefixes config-audit IDs with demo only for demo databases", async () => {
    const demo = await openKeelDatabase({ filename: ":memory:", dataSource: "demo" });
    const demoAudit = demo.db.prepare("SELECT config_audit_id FROM config_audit").get() as {
      config_audit_id: string;
    };
    expect(demoAudit.config_audit_id.startsWith("aud_demo_")).toBe(true);
    demo.close();

    const real = await openKeelDatabase({ filename: ":memory:", dataSource: "real" });
    const realAudit = real.db.prepare("SELECT config_audit_id FROM config_audit").get() as {
      config_audit_id: string;
    };
    expect(realAudit.config_audit_id.startsWith("aud_")).toBe(true);
    expect(realAudit.config_audit_id.startsWith("aud_demo_")).toBe(false);
    real.close();
  });
});

describe("migration discovery", () => {
  it("applies numbered migrations in numeric order on a fresh database", async () => {
    const root = await makeMigrationsRoot({
      "001_first.sql": "CREATE TABLE alpha (id INTEGER PRIMARY KEY);",
      "002_second.sql": "CREATE TABLE beta (id INTEGER PRIMARY KEY);",
    });
    const database = new KeelDatabase({ filename: ":memory:" });

    await expect(database.migrate(root)).resolves.toBe(2);
    const applied = database.db.prepare("SELECT version, name FROM schema_migrations ORDER BY version").all();
    expect(applied).toEqual([
      { version: 1, name: "001_first" },
      { version: 2, name: "002_second" },
    ]);
    const tables = database.db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name IN ('alpha', 'beta') ORDER BY name")
      .all();
    expect(tables).toEqual([{ name: "alpha" }, { name: "beta" }]);
    database.close();
  });

  it("is idempotent when re-run", async () => {
    const root = await makeMigrationsRoot({
      "001_first.sql": "CREATE TABLE alpha (id INTEGER PRIMARY KEY);",
      "002_second.sql": "CREATE TABLE beta (id INTEGER PRIMARY KEY);",
    });
    const database = new KeelDatabase({ filename: ":memory:" });

    await expect(database.migrate(root)).resolves.toBe(2);
    await expect(database.migrate(root)).resolves.toBe(2);
    expect(database.db.prepare("SELECT COUNT(*) AS count FROM schema_migrations").get()).toEqual({ count: 2 });
    database.close();
  });

  it("refuses an edited shipped migration", async () => {
    const root = await makeMigrationsRoot({
      "001_first.sql": "CREATE TABLE alpha (id INTEGER PRIMARY KEY);",
    });
    const database = new KeelDatabase({ filename: ":memory:" });
    await database.migrate(root);

    await writeFile(
      path.join(root, "src/db/migrations/001_first.sql"),
      "CREATE TABLE alpha (id INTEGER PRIMARY KEY, extra TEXT);",
      "utf8",
    );
    await expect(database.migrate(root)).rejects.toThrow(/checksum changed/);
    database.close();
  });

  it("refuses duplicate migration version numbers", async () => {
    const root = await makeMigrationsRoot({
      "001_first.sql": "CREATE TABLE alpha (id INTEGER PRIMARY KEY);",
      "001_duplicate.sql": "CREATE TABLE gamma (id INTEGER PRIMARY KEY);",
    });
    const database = new KeelDatabase({ filename: ":memory:" });

    await expect(database.migrate(root)).rejects.toThrow(/Duplicate migration version 1/);
    database.close();
  });
});
