/**
 * Money is always an integer number of paise (1 rupee = 100 paise).
 * Floats never hold money: they cannot represent 0.10 exactly.
 * In the database the same value is stored as `bigint`.
 */
export type Paise = number;

/** GST and other rates in basis points: 5% = 500, 18% = 1800. */
export type BasisPoints = number;

const RUPEE_PATTERN = /^-?\d+(\.\d{1,2})?$/;
const inrFormatter = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' });

export function assertPaise(value: number, label = 'amount'): Paise {
  if (!Number.isSafeInteger(value)) {
    throw new RangeError(`${label} must be a whole number of paise, got ${value}`);
  }
  return value;
}

/**
 * Parse a rupee amount typed by a user or read from a bill ("1,234.50", "12", 12.5)
 * into paise, without floating-point drift. More than 2 decimals is rejected.
 */
export function rupeesToPaise(input: string | number): Paise {
  const text = typeof input === 'number' ? String(input) : input.trim().replace(/,/g, '');
  if (!RUPEE_PATTERN.test(text)) {
    throw new RangeError(`Invalid rupee amount: "${input}"`);
  }
  const negative = text.startsWith('-');
  const [whole = '0', fraction = ''] = text.replace('-', '').split('.');
  const paise = Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
  return assertPaise(negative ? -paise : paise);
}

/** Plain decimal string for APIs and exports: 123456 -> "1234.56". */
export function paiseToRupeesString(paise: Paise): string {
  assertPaise(paise);
  const sign = paise < 0 ? '-' : '';
  const abs = Math.abs(paise);
  return `${sign}${Math.trunc(abs / 100)}.${String(abs % 100).padStart(2, '0')}`;
}

/** Display with Indian digit grouping: 12345678 -> "₹1,23,456.78". */
export function formatINR(paise: Paise): string {
  return inrFormatter.format(assertPaise(paise) / 100);
}

/** Round half away from zero for a rational numerator/denominator (both bigint, denominator > 0). */
function divRoundHalfUp(numerator: bigint, denominator: bigint): bigint {
  const negative = numerator < 0n;
  const abs = negative ? -numerator : numerator;
  const rounded = (abs * 2n + denominator) / (denominator * 2n);
  return negative ? -rounded : rounded;
}

/** `rate` (basis points) of an amount, rounded half-up to the paisa. */
export function percentOf(amount: Paise, rate: BasisPoints): Paise {
  assertPaise(amount);
  assertPaise(rate, 'rate');
  return Number(divRoundHalfUp(BigInt(amount) * BigInt(rate), 10_000n));
}

export interface GstSplit {
  /** Value before tax. */
  taxable: Paise;
  /** Total tax inside the gross amount. */
  tax: Paise;
  cgst: Paise;
  sgst: Paise;
  igst: Paise;
}

/**
 * Medicine prices (MRP) already include GST. Split a tax-inclusive amount
 * into taxable value and tax at `rate` basis points.
 * Intra-state: CGST + SGST (SGST takes the odd paisa). Inter-state: IGST only.
 */
export function splitInclusiveGst(gross: Paise, rate: BasisPoints, interState = false): GstSplit {
  assertPaise(gross, 'gross');
  if (!Number.isSafeInteger(rate) || rate < 0) {
    throw new RangeError(`GST rate must be non-negative basis points, got ${rate}`);
  }
  const taxable = Number(divRoundHalfUp(BigInt(gross) * 10_000n, 10_000n + BigInt(rate)));
  const tax = gross - taxable;
  if (interState) {
    return { taxable, tax, cgst: 0, sgst: 0, igst: tax };
  }
  const cgst = Math.trunc(tax / 2);
  return { taxable, tax, cgst, sgst: tax - cgst, igst: 0 };
}

/**
 * Price for part of a pack (loose tablets from a strip), pro rata to the pack price.
 * Rounded DOWN to the paisa so a loose sale can never exceed pro-rata MRP.
 */
export function proRataPrice(packPrice: Paise, unitsPerPack: number, units: number): Paise {
  assertPaise(packPrice, 'packPrice');
  if (!Number.isSafeInteger(unitsPerPack) || unitsPerPack <= 0) {
    throw new RangeError(`unitsPerPack must be a positive whole number, got ${unitsPerPack}`);
  }
  if (!Number.isSafeInteger(units) || units < 0) {
    throw new RangeError(`units must be a non-negative whole number, got ${units}`);
  }
  return Number((BigInt(packPrice) * BigInt(units)) / BigInt(unitsPerPack));
}
