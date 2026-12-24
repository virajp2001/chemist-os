/**
 * Effective-dated rules. Every legal fact in the catalog (schedule assignments, channel rules, tax rates) is valid
 * over a window of India business dates written as ISO `YYYY-MM-DD`. Once validated, such strings compare correctly
 * as plain strings, so no time zone or Date arithmetic is involved.
 */

/** A validity window: `effectiveFrom` is inclusive, `effectiveTo` is EXCLUSIVE, `null` means open-ended. */
export interface EffectiveWindow {
  effectiveFrom: string;
  effectiveTo: string | null;
}

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** True when `value` is a real calendar date in `YYYY-MM-DD` form (2026-02-30 is not). */
export function isIsoDate(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const match = ISO_DATE.exec(value);
  if (match === null) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (year < 1900 || month < 1 || month > 12 || day < 1) return false;
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return day <= daysInMonth;
}

/** Throws a TypeError unless `value` is a valid ISO calendar date. */
export function assertIsoDate(value: unknown, label = 'date'): asserts value is string {
  if (!isIsoDate(value)) {
    throw new TypeError(`${label} must be an ISO date (YYYY-MM-DD)`);
  }
}

/**
 * True when the window is in force on `on`: `effectiveFrom <= on && (effectiveTo === null || on < effectiveTo)`.
 * A window whose end is not after its start is empty and never in force (fail closed: the rule is treated as absent).
 */
export function isEffective(window: EffectiveWindow, on: string): boolean {
  assertIsoDate(on, 'on');
  assertIsoDate(window.effectiveFrom, 'effectiveFrom');
  if (window.effectiveTo !== null) assertIsoDate(window.effectiveTo, 'effectiveTo');
  return window.effectiveFrom <= on && (window.effectiveTo === null || on < window.effectiveTo);
}
