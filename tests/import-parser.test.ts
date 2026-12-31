import { describe, expect, it } from "vitest";
import {
  ImportParseError,
  parseDecimalToScaled,
  parsePositionsCsv,
  weightPctFor,
} from "@/domain/import/parser";

const SALT = "test-salt";

const TWO_TABLE_CSV = [
  "Account Number,Investment Name,Symbol,Shares,Share Price,Total Value,",
  "DEMO-0001,Example Company A,EXA,100,120.0000,12000.00,",
  "DEMO-0001,Example Company B,EXB,50.5,80.2500,4052.63,",
  "DEMO-0001,Example Money Market,EXMM,1000,1.0000,1000.00,",
  "DEMO-0001,Example Zero Holding,EXZ,0,0.0000,0.00,",
  "",
  "DEMO-0002,Example Company A,EXA,25,120.0000,3000.00,",
  "DEMO-0002,Example Diversifier,EXD,200,45.5000,9100.00,",
  "",
  "Trade Date,Settlement Date,Transaction Type,Investment Name,Symbol,Shares,Share Price,Total Value",
  "01/02/2027,01/03/2027,Buy,Example Company A,EXA,10,120.0000,1200.00",
].join("\n");

describe("positions CSV parser", () => {
  it("parses the two-table shape and ignores the transaction section", () => {
    const parsed = parsePositionsCsv(TWO_TABLE_CSV, { salt: SALT, source: "demo" });

    expect(parsed.transactionHistoryIgnored).toBe(true);
    expect(parsed.positions).toHaveLength(5);
    expect(parsed.accounts).toHaveLength(2);
    expect(parsed.positions.every((position) => position.ticker !== "EXA" || position.shares !== 10)).toBe(true);
  });

  it("keeps one position row per account for a repeated symbol", () => {
    const parsed = parsePositionsCsv(TWO_TABLE_CSV, { salt: SALT, source: "demo" });
    const exa = parsed.positions.filter((position) => position.ticker === "EXA");
    expect(exa).toHaveLength(2);
    expect(new Set(exa.map((position) => position.accountRef)).size).toBe(2);
  });

  it("stores fractional shares, sub-cent prices, and integer cents", () => {
    const parsed = parsePositionsCsv(TWO_TABLE_CSV, { salt: SALT, source: "demo" });
    const exb = parsed.positions.find((position) => position.ticker === "EXB");
    expect(exb?.shares).toBe(50.5);
    expect(exb?.priceUsdMicrodollars).toBe(80_250_000);
    expect(exb?.marketValueUsdCents).toBe(405_263);
  });

  it("warns about a zero-share row and excludes it from totals", () => {
    const parsed = parsePositionsCsv(TWO_TABLE_CSV, { salt: SALT, source: "demo" });
    expect(parsed.warnings.some((warning) => warning.code === "ZERO_VALUE_ROW")).toBe(true);
    expect(parsed.positions.some((position) => position.ticker === "EXZ")).toBe(false);
    expect(parsed.totalValueUsdCents).toBe(1_200_000 + 405_263 + 100_000 + 300_000 + 910_000);
  });

  it("tolerates a UTF-8 BOM and CRLF line endings", () => {
    const crlf = `\uFEFF${TWO_TABLE_CSV.replace(/\n/g, "\r\n")}`;
    const parsed = parsePositionsCsv(crlf, { salt: SALT, source: "demo" });
    expect(parsed.positions).toHaveLength(5);
  });

  it("tolerates dollar signs, thousands commas, and parentheses", () => {
    const csv = [
      "Account Number,Investment Name,Symbol,Shares,Share Price,Total Value,",
      'DEMO-0001,Example Company A,EXA,"1,000",$120.0000,"$120,000.00",',
    ].join("\n");
    const parsed = parsePositionsCsv(csv, { salt: SALT, source: "demo" });
    expect(parsed.positions[0].shares).toBe(1000);
    expect(parsed.positions[0].marketValueUsdCents).toBe(12_000_000);
  });

  it("warns rather than guessing when a value is unparseable", () => {
    const csv = [
      "Account Number,Investment Name,Symbol,Shares,Share Price,Total Value,",
      "DEMO-0001,Example Company A,EXA,not-a-number,120.0000,12000.00,",
    ].join("\n");
    const parsed = parsePositionsCsv(csv, { salt: SALT, source: "demo" });
    expect(parsed.positions).toHaveLength(0);
    expect(parsed.warnings.some((warning) => warning.code === "UNPARSEABLE_SHARES")).toBe(true);
  });

  it("never exposes a raw account number", () => {
    const parsed = parsePositionsCsv(TWO_TABLE_CSV, { salt: SALT, source: "demo" });
    const serialized = JSON.stringify(parsed);
    expect(serialized).not.toContain("DEMO-0001");
    expect(serialized).not.toContain("DEMO-0002");
    expect(parsed.accounts.every((account) => account.accountRef.startsWith("acctref_"))).toBe(true);
  });

  it("masks each account number to its last four characters", () => {
    const parsed = parsePositionsCsv(TWO_TABLE_CSV, { salt: SALT, source: "demo" });
    expect(parsed.accounts.map((account) => account.maskedAccountNumber).sort()).toEqual([
      "••••0001",
      "••••0002",
    ]);
  });

  it("computes per-account position count, total value, and top symbols", () => {
    const parsed = parsePositionsCsv(TWO_TABLE_CSV, { salt: SALT, source: "demo" });
    const first = parsed.accounts.find((account) => account.maskedAccountNumber === "••••0001");
    expect(first?.positionCount).toBe(3);
    expect(first?.totalValueUsdCents).toBe(1_200_000 + 405_263 + 100_000);
    expect(first?.topSymbols).toEqual(["EXA", "EXB", "EXMM"]);
  });

  it("caps top symbols at five, largest first", () => {
    const rows = [
      "Account Number,Investment Name,Symbol,Shares,Share Price,Total Value,",
      "DEMO-0001,Example A,AAA,1,1.0000,100.00,",
      "DEMO-0001,Example B,BBB,1,1.0000,500.00,",
      "DEMO-0001,Example C,CCC,1,1.0000,300.00,",
      "DEMO-0001,Example D,DDD,1,1.0000,700.00,",
      "DEMO-0001,Example E,EEE,1,1.0000,200.00,",
      "DEMO-0001,Example F,FFF,1,1.0000,900.00,",
    ].join("\n");
    const parsed = parsePositionsCsv(rows, { salt: SALT, source: "demo" });
    expect(parsed.accounts[0].topSymbols).toEqual(["FFF", "DDD", "BBB", "CCC", "EEE"]);
  });

  it("refuses a file without the positions header", () => {
    expect(() => parsePositionsCsv("Trade Date,Settlement Date\n01/02/2027,01/03/2027", { salt: SALT })).toThrow(
      ImportParseError,
    );
  });

  it("scales decimals without binary floating-point drift", () => {
    expect(parseDecimalToScaled("0.1", 2)).toBe(10);
    expect(parseDecimalToScaled("1.005", 2)).toBe(101);
    expect(parseDecimalToScaled("(12.34)", 2)).toBe(-1234);
    expect(parseDecimalToScaled("abc", 2)).toBeNull();
  });

  it("computes weights in percentage points", () => {
    expect(weightPctFor(2_500_000, 10_000_000)).toBe(25);
    expect(weightPctFor(1, 0)).toBe(0);
  });
});
