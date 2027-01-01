/**
 * Built-in instrument registry.
 *
 * The Vanguard CSV export carries no instrument-type field, so imported
 * instruments arrive type-unknown and the deterministic classification rules
 * never fire. This registry supplies types for a small set of well-known
 * cash-like and fund instruments, matched by symbol.
 *
 * This is extensible data, not policy: it says what an instrument *is*, never
 * what bucket it belongs in. Bucket assignment stays in the classification
 * rules and the policy profile.
 *
 * Unknown symbols stay unknown. Type is never inferred from ticker shape or
 * from name substrings.
 */

export type RegistryInstrumentType =
  | "money_market_fund"
  | "bond_fund"
  | "etf"
  | "etf_gold"
  | "us_operating_company"
  | "foreign_adr"
  | "other";

export interface RegistryEntry {
  symbol: string;
  name: string;
  instrumentType: RegistryInstrumentType;
  /** Why this type is known, shown as classification evidence. */
  note: string;
  /**
   * Optional bucket hint for a symbol whose type alone does not decide a
   * bucket. A hint is a per-symbol policy choice, not a typing fix: it is
   * weaker than a deterministic rule and weaker than Paul's override, and it
   * is recorded with its own method so the audit trail never claims a rule
   * or a manual label fired.
   */
  bucketHint?: RegistryBucketHint;
}

/** Bucket ids a registry hint may name. Never "unclassified". */
export type RegistryBucketHint =
  | "fits_preference"
  | "quality_expensive"
  | "diversifiers"
  | "speculative_tail"
  | "cash";

/**
 * Well-known cash-like and fund instruments. Symbols are matched exactly,
 * case-insensitively. Add entries here as new instruments are encountered;
 * never guess a type for a symbol that is not listed.
 */
export const INSTRUMENT_REGISTRY: RegistryEntry[] = [
  // Money-market funds: cash-like.
  { symbol: "VMFXX", name: "Vanguard Federal Money Market Fund", instrumentType: "money_market_fund", note: "Vanguard money-market fund." },
  { symbol: "VMMXX", name: "Vanguard Prime Money Market Fund", instrumentType: "money_market_fund", note: "Vanguard money-market fund." },
  { symbol: "VUSXX", name: "Vanguard Treasury Money Market Fund", instrumentType: "money_market_fund", note: "Vanguard money-market fund." },
  { symbol: "SPAXX", name: "Fidelity Government Money Market Fund", instrumentType: "money_market_fund", note: "Fidelity money-market fund." },
  { symbol: "FDRXX", name: "Fidelity Government Cash Reserves", instrumentType: "money_market_fund", note: "Fidelity money-market fund." },
  { symbol: "SWVXX", name: "Schwab Value Advantage Money Fund", instrumentType: "money_market_fund", note: "Schwab money-market fund." },

  // Bond funds: ballast.
  { symbol: "BND", name: "Vanguard Total Bond Market ETF", instrumentType: "bond_fund", note: "Broad bond-market fund." },
  { symbol: "AGG", name: "iShares Core U.S. Aggregate Bond ETF", instrumentType: "bond_fund", note: "Broad bond-market fund." },
  { symbol: "VBTLX", name: "Vanguard Total Bond Market Index Fund", instrumentType: "bond_fund", note: "Broad bond-market fund." },
  { symbol: "BNDX", name: "Vanguard Total International Bond ETF", instrumentType: "bond_fund", note: "International bond fund." },
  { symbol: "TLT", name: "iShares 20+ Year Treasury Bond ETF", instrumentType: "bond_fund", note: "Long-term Treasury bond fund." },
  { symbol: "IEF", name: "iShares 7-10 Year Treasury Bond ETF", instrumentType: "bond_fund", note: "Intermediate Treasury bond fund." },
  { symbol: "SHY", name: "iShares 1-3 Year Treasury Bond ETF", instrumentType: "bond_fund", note: "Short-term Treasury bond fund." },
  { symbol: "TIP", name: "iShares TIPS Bond ETF", instrumentType: "bond_fund", note: "Inflation-protected bond fund." },

  // Gold ETFs: diversifiers, exempt from the single-name cap. A distinct
  // type so the deterministic rule files them into diversifiers without
  // pretending they are bond funds.
  { symbol: "GLD", name: "SPDR Gold Shares", instrumentType: "etf_gold", note: "Gold exchange-traded fund." },
  { symbol: "IAU", name: "iShares Gold Trust", instrumentType: "etf_gold", note: "Gold exchange-traded fund." },
  { symbol: "GLDM", name: "SPDR Gold MiniShares Trust", instrumentType: "etf_gold", note: "Gold exchange-traded fund." },
  { symbol: "SGOL", name: "abrdn Physical Gold Shares ETF", instrumentType: "etf_gold", note: "Gold exchange-traded fund." },
  { symbol: "AAAU", name: "Goldman Sachs Physical Gold ETF", instrumentType: "etf_gold", note: "Gold exchange-traded fund." },

  // Broad-market ETFs: diversifiers, exempt from the single-name cap.
  { symbol: "VTI", name: "Vanguard Total Stock Market ETF", instrumentType: "etf", note: "Broad-market exchange-traded fund." },
  { symbol: "VOO", name: "Vanguard S&P 500 ETF", instrumentType: "etf", note: "Broad-market exchange-traded fund." },
  { symbol: "SPY", name: "SPDR S&P 500 ETF Trust", instrumentType: "etf", note: "Broad-market exchange-traded fund." },
  { symbol: "ITOT", name: "iShares Core S&P Total U.S. Stock Market ETF", instrumentType: "etf", note: "Broad-market exchange-traded fund." },
  { symbol: "VXUS", name: "Vanguard Total International Stock ETF", instrumentType: "etf", note: "International equity exchange-traded fund." },
  { symbol: "VEA", name: "Vanguard FTSE Developed Markets ETF", instrumentType: "etf", note: "International equity exchange-traded fund." },
  { symbol: "VWO", name: "Vanguard FTSE Emerging Markets ETF", instrumentType: "etf", note: "Emerging-market equity exchange-traded fund." },

  // Sector and country equity ETFs. Typed only: no deterministic bucket rule
  // applies to a generic equity ETF. EWY and XAR carry a bucket hint, which is
  // a per-symbol policy choice, not a typing fix.
  { symbol: "EWY", name: "iShares MSCI South Korea ETF", instrumentType: "etf", note: "Country equity exchange-traded fund.", bucketHint: "diversifiers" },
  { symbol: "XAR", name: "SPDR S&P Aerospace & Defense ETF", instrumentType: "etf", note: "Sector equity exchange-traded fund.", bucketHint: "diversifiers" },
];

const registryBySymbol = new Map(
  INSTRUMENT_REGISTRY.map((entry) => [entry.symbol.toUpperCase(), entry]),
);

export function lookupInstrument(symbol: string): RegistryEntry | null {
  return registryBySymbol.get(symbol.trim().toUpperCase()) ?? null;
}

/**
 * The instrument type to use for a symbol, or null when the symbol is not in
 * the registry. Never guesses.
 */
export function registryInstrumentType(symbol: string): RegistryInstrumentType | null {
  return lookupInstrument(symbol)?.instrumentType ?? null;
}
