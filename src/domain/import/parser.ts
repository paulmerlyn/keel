import { createHmac } from "node:crypto";

/**
 * Pure Vanguard positions CSV parser.
 *
 * The export contains two tables in one file: a positions table first, then a
 * transaction-history table. Phase 1 imports positions only, so parsing stops
 * at the transaction header and reports that history was present but ignored.
 *
 * No database access, no logging of file contents, and no raw account numbers
 * leave this module: accounts are identified only by a salted hash.
 */

export interface ImportWarning {
  row: number | null;
  code: string;
  message: string;
}

export interface ParsedPosition {
  accountRef: string;
  investmentName: string;
  ticker: string;
  shares: number;
  priceUsdMicrodollars: number | null;
  marketValueUsdCents: number;
  sourceRowNumber: number;
}

export interface ParsedAccount {
  accountRef: string;
  sourceRefHash: string;
  /**
   * Last four characters of the account number, for example `••••1234`.
   * Returned only in the local preview response; never stored or logged.
   */
  maskedAccountNumber: string;
  positionCount: number;
  totalValueUsdCents: number;
  topSymbols: string[];
}

export interface ParsedImport {
  accounts: ParsedAccount[];
  positions: ParsedPosition[];
  warnings: ImportWarning[];
  transactionHistoryIgnored: boolean;
  rowCount: number;
  totalValueUsdCents: number;
}

export interface ParseOptions {
  salt: string;
  source?: "real" | "demo";
}

export class ImportParseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ImportParseError";
  }
}

const POSITIONS_HEADER = [
  "account number",
  "investment name",
  "symbol",
  "shares",
  "share price",
  "total value",
];

const TRANSACTION_HEADER_MARKERS = ["trade date", "settlement date", "transaction type"];

function normalizeHeader(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, " ");
}

function splitCsvLine(line: string): string[] {
  const fields: string[] = [];
  let current = "";
  let inQuotes = false;
  for (let index = 0; index < line.length; index += 1) {
    const character = line[index];
    if (inQuotes) {
      if (character === '"') {
        if (line[index + 1] === '"') {
          current += '"';
          index += 1;
        } else {
          inQuotes = false;
        }
      } else {
        current += character;
      }
    } else if (character === '"') {
      inQuotes = true;
    } else if (character === ",") {
      fields.push(current);
      current = "";
    } else {
      current += character;
    }
  }
  fields.push(current);
  return fields;
}

function isPositionsHeader(fields: string[]): boolean {
  const normalized = fields.map(normalizeHeader);
  return POSITIONS_HEADER.every((name, index) => normalized[index] === name);
}

function isTransactionHeader(fields: string[]): boolean {
  const normalized = fields.map(normalizeHeader);
  return TRANSACTION_HEADER_MARKERS.some((marker) => normalized.includes(marker));
}

interface CleanedNumeric {
  negative: boolean;
  body: string;
}

function cleanNumeric(raw: string): CleanedNumeric | null {
  let body = raw.trim().replace(/[$,\s]/g, "");
  if (body === "") return null;
  let negative = false;
  if (/^\(.*\)$/.test(body)) {
    negative = true;
    body = body.slice(1, -1);
  }
  if (body.startsWith("-")) {
    negative = !negative;
    body = body.slice(1);
  } else if (body.startsWith("+")) {
    body = body.slice(1);
  }
  if (!/^\d+(?:\.\d+)?$/.test(body)) return null;
  return { negative, body };
}

/**
 * Parse a decimal string into an integer scaled by `10 ** scale`, rounding
 * half up. String arithmetic avoids binary floating-point money errors.
 */
export function parseDecimalToScaled(raw: string, scale: number): number | null {
  const cleaned = cleanNumeric(raw);
  if (!cleaned) return null;
  const [integerPart, fractionPart = ""] = cleaned.body.split(".");
  const padded = (fractionPart + "0".repeat(scale)).slice(0, scale);
  const remainder = fractionPart.slice(scale);
  let value = Number(integerPart) * 10 ** scale + Number(padded || "0");
  if (remainder.length > 0 && Number(remainder[0]) >= 5) value += 1;
  return cleaned.negative ? -value : value;
}

export function parseDecimal(raw: string): number | null {
  const cleaned = cleanNumeric(raw);
  if (!cleaned) return null;
  const value = Number(cleaned.body);
  return cleaned.negative ? -value : value;
}

export function accountRefFor(
  accountNumber: string,
  salt: string,
  source: "real" | "demo",
): { accountRef: string; sourceRefHash: string } {
  const digest = createHmac("sha256", salt).update(accountNumber).digest("hex");
  const marker = source === "demo" ? "demo_" : "";
  return { accountRef: `acctref_${marker}${digest.slice(0, 16)}`, sourceRefHash: digest };
}

/**
 * Mask an account number to its last four characters, for example `••••1234`.
 * Used only for local preview recognition; never persisted or logged.
 */
export function maskAccountNumber(accountNumber: string): string {
  const trimmed = accountNumber.trim();
  const lastFour = trimmed.slice(-4);
  return `••••${lastFour}`;
}

export function parsePositionsCsv(text: string, options: ParseOptions): ParsedImport {
  const source = options.source ?? "real";
  const cleaned = text.replace(/^\uFEFF/, "");
  const lines = cleaned.split(/\r\n|\n|\r/);

  const warnings: ImportWarning[] = [];
  const positions: ParsedPosition[] = [];
  const accounts = new Map<string, ParsedAccount>();
  let transactionHistoryIgnored = false;
  let headerSeen = false;
  let rowCount = 0;

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    const rowNumber = index + 1;
    if (line.trim() === "") continue;
    const fields = splitCsvLine(line);

    if (!headerSeen) {
      if (isPositionsHeader(fields)) {
        headerSeen = true;
        continue;
      }
      throw new ImportParseError(
        "The file does not start with the expected positions header.",
      );
    }

    if (isTransactionHeader(fields)) {
      transactionHistoryIgnored = true;
      break;
    }

    if (isPositionsHeader(fields)) {
      warnings.push({
        row: rowNumber,
        code: "REPEATED_HEADER",
        message: "A repeated positions header was skipped.",
      });
      continue;
    }

    rowCount += 1;

    const accountNumber = (fields[0] ?? "").trim();
    const investmentName = (fields[1] ?? "").trim();
    const ticker = (fields[2] ?? "").trim().toUpperCase();

    if (accountNumber === "") {
      warnings.push({
        row: rowNumber,
        code: "MISSING_ACCOUNT_NUMBER",
        message: "The row has no account number and was skipped.",
      });
      continue;
    }
    if (ticker === "") {
      warnings.push({
        row: rowNumber,
        code: "MISSING_SYMBOL",
        message: "The row has no symbol and was skipped.",
      });
      continue;
    }

    const shares = parseDecimal(fields[3] ?? "");
    if (shares === null) {
      warnings.push({
        row: rowNumber,
        code: "UNPARSEABLE_SHARES",
        message: "The share count could not be read and the row was skipped.",
      });
      continue;
    }

    const marketValueUsdCents = parseDecimalToScaled(fields[5] ?? "", 2);
    if (marketValueUsdCents === null) {
      warnings.push({
        row: rowNumber,
        code: "UNPARSEABLE_TOTAL_VALUE",
        message: "The total value could not be read and the row was skipped.",
      });
      continue;
    }

    const priceUsdMicrodollars = parseDecimalToScaled(fields[4] ?? "", 6);
    if (priceUsdMicrodollars === null) {
      warnings.push({
        row: rowNumber,
        code: "UNPARSEABLE_SHARE_PRICE",
        message: "The share price could not be read; it will be stored as null.",
      });
    }

    if (shares === 0 && marketValueUsdCents === 0) {
      warnings.push({
        row: rowNumber,
        code: "ZERO_VALUE_ROW",
        message:
          "The row has zero shares and zero value; it is excluded from weights and classification.",
      });
      continue;
    }

    const { accountRef, sourceRefHash } = accountRefFor(accountNumber, options.salt, source);
    const existing = accounts.get(accountRef);
    if (existing) {
      existing.positionCount += 1;
      existing.totalValueUsdCents += marketValueUsdCents;
    } else {
      accounts.set(accountRef, {
        accountRef,
        sourceRefHash,
        maskedAccountNumber: maskAccountNumber(accountNumber),
        positionCount: 1,
        totalValueUsdCents: marketValueUsdCents,
        topSymbols: [],
      });
    }

    positions.push({
      accountRef,
      investmentName,
      ticker,
      shares,
      priceUsdMicrodollars,
      marketValueUsdCents,
      sourceRowNumber: rowNumber,
    });
  }

  if (!headerSeen) {
    throw new ImportParseError(
      "The file does not contain the expected positions header.",
    );
  }

  const totalValueUsdCents = positions.reduce(
    (sum, position) => sum + position.marketValueUsdCents,
    0,
  );

  // Largest holdings per account, as a recognition cross-check.
  const symbolValuesByAccount = new Map<string, Map<string, number>>();
  for (const position of positions) {
    let bySymbol = symbolValuesByAccount.get(position.accountRef);
    if (!bySymbol) {
      bySymbol = new Map<string, number>();
      symbolValuesByAccount.set(position.accountRef, bySymbol);
    }
    bySymbol.set(
      position.ticker,
      (bySymbol.get(position.ticker) ?? 0) + position.marketValueUsdCents,
    );
  }
  for (const account of accounts.values()) {
    const bySymbol = symbolValuesByAccount.get(account.accountRef);
    if (!bySymbol) continue;
    account.topSymbols = [...bySymbol.entries()]
      .sort((left, right) => right[1] - left[1] || left[0].localeCompare(right[0]))
      .slice(0, 5)
      .map(([ticker]) => ticker);
  }

  return {
    accounts: [...accounts.values()],
    positions,
    warnings,
    transactionHistoryIgnored,
    rowCount,
    totalValueUsdCents,
  };
}

export function weightPctFor(marketValueUsdCents: number, totalValueUsdCents: number): number {
  if (totalValueUsdCents <= 0) return 0;
  return (marketValueUsdCents / totalValueUsdCents) * 100;
}
