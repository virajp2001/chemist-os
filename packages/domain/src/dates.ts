/** Default shop timezone. Every shop stores its own `tz`; this is only the fallback. */
export const INDIA_TZ = 'Asia/Kolkata';

/** Calendar date as `YYYY-MM-DD`. */
export type BusinessDate = string;

/** Expiry printed on a medicine pack is a month, not a day. */
export interface ExpiryMonth {
  year: number;
  /** 1–12 */
  month: number;
}

const dateParts = (instant: Date, timeZone: string) => {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).formatToParts(instant);
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  return { year: get('year'), month: get('month'), day: get('day') };
};

/**
 * The shop's calendar date for an instant. Day close, reports and register dates use this,
 * never the server's timezone: 11:30 pm in Kolkata is still "today" there.
 */
export function businessDate(instant: Date, timeZone: string = INDIA_TZ): BusinessDate {
  const { year, month, day } = dateParts(instant, timeZone);
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/** Indian financial year (April–March) for an instant, e.g. "2026-27". Drives invoice series. */
export function financialYear(instant: Date, timeZone: string = INDIA_TZ): string {
  const { year, month } = dateParts(instant, timeZone);
  const start = month >= 4 ? year : year - 1;
  return `${start}-${String((start + 1) % 100).padStart(2, '0')}`;
}

/**
 * Parse an expiry as printed or typed: "08/27", "8/2027", "2027-08".
 * Two-digit years are 20xx.
 */
export function parseExpiry(input: string): ExpiryMonth {
  const text = input.trim();
  let year: number;
  let month: number;
  const iso = /^(\d{4})-(\d{1,2})$/.exec(text);
  const printed = /^(\d{1,2})\s*[/-]\s*(\d{2}|\d{4})$/.exec(text);
  if (iso) {
    year = Number(iso[1]);
    month = Number(iso[2]);
  } else if (printed) {
    month = Number(printed[1]);
    const y = printed[2]!;
    year = y.length === 2 ? 2000 + Number(y) : Number(y);
  } else {
    throw new RangeError(`Invalid expiry "${input}". Use MM/YY, MM/YYYY or YYYY-MM`);
  }
  if (month < 1 || month > 12) {
    throw new RangeError(`Invalid expiry month in "${input}"`);
  }
  return { year, month };
}

const monthIndex = ({ year, month }: ExpiryMonth) => year * 12 + (month - 1);

const toExpiryMonth = (date: BusinessDate): ExpiryMonth => {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!match) throw new RangeError(`Invalid business date "${date}"`);
  return { year: Number(match[1]), month: Number(match[2]) };
};

/**
 * A pack marked "EXP 08/2027" may be sold until 31 Aug 2027 and is expired from 1 Sep 2027.
 * (Convention to be confirmed by the pharmacist adviser before R1; see architecture §I.)
 */
export function isExpired(expiry: ExpiryMonth, on: BusinessDate): boolean {
  return monthIndex(toExpiryMonth(on)) > monthIndex(expiry);
}

/** Whole months from `on`'s month to the expiry month (0 = expires this month, negative = expired). */
export function monthsToExpiry(expiry: ExpiryMonth, on: BusinessDate): number {
  return monthIndex(expiry) - monthIndex(toExpiryMonth(on));
}

export const formatExpiry = ({ year, month }: ExpiryMonth): string => `${String(month).padStart(2, '0')}/${year}`;
