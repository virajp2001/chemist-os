import { assertIsoDate, isEffective } from './dates.js';

/** A GST rate row: brand-specific when `brandProductId` is set, otherwise it applies by HSN prefix. */
export interface GstRateRow {
  brandProductId: string | null;
  /** HSN code of 4, 6 or 8 digits. */
  hsn: string;
  /** Rate in basis points (500 = 5%), integer 0..2800. */
  gstRateBp: number;
  effectiveFrom: string;
  effectiveTo: string | null;
}

export interface GstRateQuery {
  brandId: string;
  /** The brand's HSN code, or null when it has none (only brand-specific rates can then apply). */
  hsn: string | null;
  on: string;
  rates: readonly GstRateRow[];
}

/** Highest GST rate in basis points (28%). */
export const MAX_GST_RATE_BP = 2800;

const HSN = /^\d{4}(\d{2}){0,2}$/;

/** Rate data that contradicts itself; the caller must not guess a rate (fix the data instead). */
export class CatalogDataConflictError extends Error {
  readonly code = 'CATALOG_DATA_CONFLICT';
  constructor(message: string) {
    super(message);
    this.name = 'CatalogDataConflictError';
  }
}

function validateRow(row: GstRateRow): void {
  if (!Number.isInteger(row.gstRateBp) || row.gstRateBp < 0 || row.gstRateBp > MAX_GST_RATE_BP) {
    throw new RangeError(`gstRateBp must be an integer 0..${MAX_GST_RATE_BP}`);
  }
  if (typeof row.hsn !== 'string' || !HSN.test(row.hsn)) throw new TypeError('hsn must be 4, 6 or 8 digits');
}

/**
 * The GST rate in force for a brand, in basis points.
 * A brand-specific row wins; otherwise the longest HSN prefix among brand-agnostic rows (8 > 6 > 4 digits).
 * Returns null when nothing applies: the caller must refuse to bill (fail closed).
 *
 * @throws CatalogDataConflictError when two rows in force tie at the winning specificity.
 * @throws RangeError / TypeError for an invalid rate, HSN or date in any row.
 */
export function resolveGstRate(query: GstRateQuery): number | null {
  const { brandId, hsn, on, rates } = query;
  assertIsoDate(on, 'on');
  if (hsn !== null && !HSN.test(hsn)) throw new TypeError('hsn must be 4, 6 or 8 digits');
  for (const row of rates) validateRow(row);
  const inForce = rates.filter((r) => isEffective(r, on));

  const brandRows = inForce.filter((r) => r.brandProductId === brandId);
  if (brandRows.length > 1) {
    throw new CatalogDataConflictError(`${brandRows.length} brand-specific GST rates in force on ${on}`);
  }
  if (brandRows[0] !== undefined) return brandRows[0].gstRateBp;
  if (hsn === null) return null;

  const hsnRows = inForce.filter((r) => r.brandProductId === null && hsn.startsWith(r.hsn));
  const longest = Math.max(0, ...hsnRows.map((r) => r.hsn.length));
  const winners = hsnRows.filter((r) => r.hsn.length === longest);
  if (winners.length > 1) {
    throw new CatalogDataConflictError(`${winners.length} GST rates for HSN prefix ${winners[0]?.hsn} on ${on}`);
  }
  return winners[0]?.gstRateBp ?? null;
}
