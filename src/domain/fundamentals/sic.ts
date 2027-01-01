/**
 * SIC code to broad sector mapping.
 *
 * The SEC assigns every filer a Standard Industrial Classification code and a
 * plain-English description. The description is evidence; the broad sector is
 * a deterministic label derived from the code so the model sees a stable
 * vocabulary instead of a four-digit number.
 *
 * This table is data, reviewed like the instrument registry. It is not a
 * policy rule: sector is evidence for a holding's role, never a bucket
 * decision on its own.
 */

export interface SicRange {
  /** Inclusive lower bound. */
  from: number;
  /** Inclusive upper bound. */
  to: number;
  sector: string;
}

/**
 * Broad sector ranges, ordered so the first match wins.
 *
 * Ranges follow the SEC's SIC division structure, grouped into the sectors
 * Keel cares about for role evidence.
 */
export const SIC_SECTORS: readonly SicRange[] = [
  // Agriculture, forestry, fishing.
  { from: 100, to: 999, sector: "agriculture" },
  // Metal, coal, oil and gas extraction.
  { from: 1000, to: 1499, sector: "energy" },
  // Building construction and contractors.
  { from: 1500, to: 1799, sector: "construction" },
  // Food, tobacco, textiles, apparel, lumber, furniture, paper, printing.
  { from: 2000, to: 2799, sector: "consumer" },
  // Chemicals, petroleum refining, rubber, plastics, leather, stone, glass, metals.
  { from: 2800, to: 3499, sector: "materials" },
  // Industrial machinery, electrical equipment, transport equipment.
  { from: 3500, to: 3799, sector: "industrials" },
  // Measuring instruments, photographic, watches.
  { from: 3800, to: 3899, sector: "technology" },
  // Railroad, trucking, water transport, air transport, pipelines.
  { from: 4000, to: 4799, sector: "shipping_transport" },
  // Communications.
  { from: 4800, to: 4899, sector: "communications" },
  // Electric, gas, water, sanitary services.
  { from: 4900, to: 4999, sector: "utilities" },
  // Wholesale trade.
  { from: 5000, to: 5199, sector: "consumer" },
  // Building materials, hardware, general merchandise, food, auto, apparel, home.
  { from: 5200, to: 5999, sector: "consumer" },
  // Depository institutions, credit, securities, insurance, real estate,
  // holding and investment offices.
  { from: 6000, to: 6799, sector: "financials" },
  // Hotels, personal services, auto repair, motion pictures.
  { from: 7000, to: 7299, sector: "consumer" },
  // Computer programming, data processing, and prepackaged software.
  { from: 7300, to: 7399, sector: "technology" },
  // Business services, advertising, credit reporting, repair.
  { from: 7400, to: 7999, sector: "consumer" },
  // Health services.
  { from: 8000, to: 8099, sector: "healthcare" },
  // Educational, social, museums, membership organizations.
  { from: 8100, to: 8699, sector: "consumer" },
  // Engineering, accounting, research, management, and related services.
  { from: 8700, to: 8999, sector: "industrials" },
];

/**
 * Map an SIC code to a broad sector label.
 *
 * Returns null when the code is missing or matches no range, so the caller
 * records an explicit data gap rather than guessing a sector.
 */
export function sectorForSic(sic: number | null | undefined): string | null {
  if (sic === null || sic === undefined || !Number.isFinite(sic)) return null;
  for (const range of SIC_SECTORS) {
    if (sic >= range.from && sic <= range.to) return range.sector;
  }
  return null;
}
