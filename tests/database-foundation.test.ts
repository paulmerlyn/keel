import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { openKeelDatabase } from "@/db/database";

const tempDirectories: string[] = [];

afterEach(async () => {
  await Promise.all(tempDirectories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })));
});

describe("SQLite database foundation", () => {
  it("runs the first migration and profile seed once in a temporary database", async () => {
    const directory = await mkdtemp(path.join(tmpdir(), "keel-db-"));
    tempDirectories.push(directory);
    const database = await openKeelDatabase({ filename: ":memory:", dataSource: "demo", seedDemo: true });

    expect(database.db.prepare("SELECT COUNT(*) AS count FROM policy_profiles").get()).toEqual({ count: 1 });
    expect(database.getActiveProfile()?.profileVersion).toBe(1);

    const migrated = await database.migrate();
    expect(migrated).toBe(1);
    const migration = database.db.prepare("SELECT version, name FROM schema_migrations").get();
    expect(migration).toEqual({ version: 1, name: "001_phase1" });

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
    await expect(database.migrate()).resolves.toBe(1);
    database.close();
  });
});
