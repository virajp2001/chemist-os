const GSTIN_CHARS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';
/** 2-digit state code, 10-char PAN, entity number, 'Z', check character. */
const GSTIN_FORMAT = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;

/** The GSTIN check character (15th) computed from the first 14 characters (mod-36 algorithm). */
export function gstinCheckChar(first14: string): string {
  let sum = 0;
  for (let i = 0; i < 14; i++) {
    const product = GSTIN_CHARS.indexOf(first14[i]!) * (i % 2 === 0 ? 1 : 2);
    sum += Math.floor(product / 36) + (product % 36);
  }
  return GSTIN_CHARS[(36 - (sum % 36)) % 36]!;
}

/** Uppercased, space-free GSTIN if its format and check character are valid; otherwise null. */
export function normalizeGstin(input: string): string | null {
  const gstin = input.replace(/\s/g, '').toUpperCase();
  if (!GSTIN_FORMAT.test(gstin)) return null;
  return gstinCheckChar(gstin.slice(0, 14)) === gstin[14] ? gstin : null;
}

/** Indian PIN codes have 6 digits and never start with 0. */
export function isValidPincode(input: string): boolean {
  return /^[1-9][0-9]{5}$/.test(input);
}

/** Generous bounding box around India (mainland and islands). Rejects swapped or zero coordinates. */
export const INDIA_BOUNDS = { minLat: 6.0, maxLat: 37.6, minLng: 68.0, maxLng: 97.5 } as const;

export function isInIndia(lat: number, lng: number): boolean {
  return (
    lat >= INDIA_BOUNDS.minLat && lat <= INDIA_BOUNDS.maxLat && lng >= INDIA_BOUNDS.minLng && lng <= INDIA_BOUNDS.maxLng
  );
}

/** Licence numbers as printed vary in spacing and case; store one canonical form for duplicate checks. */
export function normalizeLicenceNo(input: string): string {
  return input
    .trim()
    .toUpperCase()
    .replace(/\s+/g, ' ')
    .replace(/\s*([/-])\s*/g, '$1');
}
