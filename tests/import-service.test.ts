import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { openKeelDatabase } from "@/db/database";
import { commitImport, ImportServiceError, previewImport } from "@/domain/import/service";

const SALT = "test-salt";
const tempDirectories: string[] = [];

const originalDatasetId = process.env.KEEL_DATASET_ID;

afterEach(async () => {
  await Promise.all(tempDirectories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })));
  if (originalDatasetId === undefined) delete process.env.KEEL_DATASET_ID;
  else process.env.KEEL_DATASET_ID = originalDatasetId;
});

/**
 * A real-source database with no demo seeding, so import tests start from an
 * empty positions table.
 */
async function openEmptyDatabase() {
  process.env.KEEL_DATASET_ID = "test-portfolio";
  return openKeelDatabase({ filename: ":memory:", dataSource: "real" });
}

const CSV = [
  "Account Number,Investment Name,Symbol,Shares,Share Price,Total Value,",
  "DEMO-0001,Example Company A,EXA,100,120.0000,12000.00,",
  "DEMO-0001,Example Company B,EXB,50.5,80.2500,4052.63,",
  "",
  "DEMO-0002,Example Company A,EXA,25,120.0000,3000.00,",
  "",
  "Trade Date,Settlement Date,Transaction Type,Investment Name,Symbol,Shares,Share Price,Total Value",
  "01/02/2027,01/03/2027,Buy,Example Company A,EXA,10,120.0000,1200.00",
].join("\n");

async function makeRoot(): Promise<string> {
  const root = await mkdtemp(path.join(tmpdir(), "keel-import-"));
  tempDirectories.push(root);
  return root;
}

describe("import preview and commit", () => {
  it("previews without writing positions, then commits in one transaction", async () => {
    const root = await makeRoot();
    const database = await openEmptyDatabase();

    const preview = await previewImport(database, {
      csvText: CSV,
      fileName: "demo-positions.csv",
      source: "real",
      salt: SALT,
      root,
    });

    expect(preview.status).toBe("preview");
    expect(preview.asOf).toBeNull();
    expect(preview.asOfGuess).not.toBeNull();
    expect(preview.accounts.every((account) => account.needsMapping)).toBe(true);
    expect(database.db.prepare("SELECT COUNT(*) AS count FROM positions").get()).toEqual({ count: 0 });

    const result = await commitImport(database, {
      importId: preview.importId,
      asOf: "2027-01-15",
      accountMappings: preview.accounts.map((account, index) => ({
        accountRef: account.accountRef,
        label: `demo_account_${index + 1}`,
        accountType: "taxable",
      })),
      salt: SALT,
      root,
    });

    expect(result.status).toBe("committed");
    expect(result.snapshotId).not.toBeNull();
    expect(result.positionsStored).toBe(3);
    expect(result.classificationsQueued).toEqual(["EXA", "EXB"]);
    expect(result.aiStatus).toBe("not_requested");
    expect(database.db.prepare("SELECT COUNT(*) AS count FROM positions").get()).toEqual({ count: 3 });
    database.close();
  });

  it("refuses to commit without a confirmed as-of date", async () => {
    const root = await makeRoot();
    const database = await openEmptyDatabase();
    const preview = await previewImport(database, {
      csvText: CSV,
      fileName: "demo-positions.csv",
      source: "real",
      salt: SALT,
      root,
    });

    await expect(
      commitImport(database, { importId: preview.importId, salt: SALT, root }),
    ).rejects.toThrow(/as-of date/i);
    database.close();
  });

  it("refuses to commit while an account still needs mapping", async () => {
    const root = await makeRoot();
    const database = await openEmptyDatabase();
    const preview = await previewImport(database, {
      csvText: CSV,
      fileName: "demo-positions.csv",
      source: "real",
      salt: SALT,
      root,
    });

    await expect(
      commitImport(database, { importId: preview.importId, asOf: "2027-01-15", salt: SALT, root }),
    ).rejects.toThrow(/label and type/i);
    database.close();
  });

  it("reports an identical re-import as already imported", async () => {
    const root = await makeRoot();
    const database = await openEmptyDatabase();
    const preview = await previewImport(database, {
      csvText: CSV,
      fileName: "demo-positions.csv",
      source: "real",
      salt: SALT,
      root,
    });
    await commitImport(database, {
      importId: preview.importId,
      asOf: "2027-01-15",
      accountMappings: preview.accounts.map((account, index) => ({
        accountRef: account.accountRef,
        label: `demo_account_${index + 1}`,
        accountType: "taxable",
      })),
      salt: SALT,
      root,
    });

    await expect(
      previewImport(database, {
        csvText: CSV,
        fileName: "demo-positions.csv",
        source: "real",
        salt: SALT,
        root,
      }),
    ).rejects.toThrow(/already imported/i);
    database.close();
  });

  it("reuses known account labels on a later import", async () => {
    const root = await makeRoot();
    const database = await openEmptyDatabase();
    const first = await previewImport(database, {
      csvText: CSV,
      fileName: "demo-positions.csv",
      source: "real",
      salt: SALT,
      root,
    });
    await commitImport(database, {
      importId: first.importId,
      asOf: "2027-01-15",
      accountMappings: first.accounts.map((account, index) => ({
        accountRef: account.accountRef,
        label: `demo_account_${index + 1}`,
        accountType: "taxable",
      })),
      salt: SALT,
      root,
    });

    const changed = CSV.replace("12000.00", "12500.00");
    const second = await previewImport(database, {
      csvText: changed,
      fileName: "demo-positions-2.csv",
      source: "real",
      salt: SALT,
      root,
    });
    expect(second.accounts.every((account) => account.needsMapping === false)).toBe(true);
    expect(second.diff.changed).toContain("EXA");
    database.close();
  });

  it("raises a typed error for an unknown import id", async () => {
    const root = await makeRoot();
    const database = await openEmptyDatabase();
    await expect(
      commitImport(database, { importId: "imp_demo_999", asOf: "2027-01-15", salt: SALT, root }),
    ).rejects.toBeInstanceOf(ImportServiceError);
    database.close();
  });

  it("never stores a raw or masked account number in the database", async () => {
    const root = await makeRoot();
    const database = await openEmptyDatabase();
    const preview = await previewImport(database, {
      csvText: CSV,
      fileName: "demo-positions.csv",
      source: "real",
      salt: SALT,
      root,
    });
    await commitImport(database, {
      importId: preview.importId,
      asOf: "2027-01-15",
      accountMappings: preview.accounts.map((account, index) => ({
        accountRef: account.accountRef,
        label: `demo_account_${index + 1}`,
        accountType: "taxable",
      })),
      salt: SALT,
      root,
    });

    const tables = database.db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table'")
      .all() as Array<{ name: string }>;
    const dump = tables
      .map((table) => JSON.stringify(database.db.prepare(`SELECT * FROM ${table.name}`).all()))
      .join("\n");

    expect(dump).not.toContain("DEMO-0001");
    expect(dump).not.toContain("DEMO-0002");
    expect(dump).not.toContain("••••0001");
    expect(dump).not.toContain("••••0002");
    database.close();
  });

  it("never logs a raw or masked account number during preview and commit", async () => {
    const root = await makeRoot();
    const database = await openEmptyDatabase();
    const captured: string[] = [];
    const originalLog = console.log;
    const originalError = console.error;
    const originalWarn = console.warn;
    console.log = (...args: unknown[]) => captured.push(args.map(String).join(" "));
    console.error = (...args: unknown[]) => captured.push(args.map(String).join(" "));
    console.warn = (...args: unknown[]) => captured.push(args.map(String).join(" "));
    try {
      const preview = await previewImport(database, {
        csvText: CSV,
        fileName: "demo-positions.csv",
        source: "real",
        salt: SALT,
        root,
      });
      await commitImport(database, {
        importId: preview.importId,
        asOf: "2027-01-15",
        accountMappings: preview.accounts.map((account, index) => ({
          accountRef: account.accountRef,
          label: `demo_account_${index + 1}`,
          accountType: "taxable",
        })),
        salt: SALT,
        root,
      });
    } finally {
      console.log = originalLog;
      console.error = originalError;
      console.warn = originalWarn;
    }

    const logged = captured.join("\n");
    expect(logged).not.toContain("DEMO-0001");
    expect(logged).not.toContain("••••0001");
    database.close();
  });
});
