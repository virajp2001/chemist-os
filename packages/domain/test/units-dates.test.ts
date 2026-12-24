import { describe, expect, it } from 'vitest';
import {
  businessDate,
  financialYear,
  formatExpiry,
  isExpired,
  isUuid,
  monthsToExpiry,
  newId,
  parseExpiry,
  splitBaseUnits,
  toBaseUnits
} from '../src/index.js';

describe('pack and base units', () => {
  it('converts packs + loose to base units and back', () => {
    expect(toBaseUnits({ packs: 1, loose: 3 }, 10)).toBe(13);
    expect(splitBaseUnits(13, 10)).toEqual({ packs: 1, loose: 3 });
    expect(splitBaseUnits(0, 10)).toEqual({ packs: 0, loose: 0 });
  });

  it('round-trips for any quantity', () => {
    for (let base = 0; base < 200; base++) {
      expect(toBaseUnits(splitBaseUnits(base, 15), 15)).toBe(base);
    }
  });

  it('rejects zero, negative or fractional values', () => {
    expect(() => toBaseUnits({ packs: 1, loose: 0 }, 0)).toThrow(RangeError);
    expect(() => toBaseUnits({ packs: -1, loose: 0 }, 10)).toThrow(RangeError);
    expect(() => splitBaseUnits(2.5, 10)).toThrow(RangeError);
  });
});

describe('businessDate', () => {
  it("uses the shop's timezone, not the server's", () => {
    const instant = new Date('2026-12-24T18:45:00Z'); // 00:15 on 25 Dec in India
    expect(businessDate(instant)).toBe('2026-12-25');
    expect(businessDate(instant, 'UTC')).toBe('2026-12-24');
  });
});

describe('financialYear', () => {
  it('switches on 1 April in India', () => {
    expect(financialYear(new Date('2027-03-31T18:00:00Z'))).toBe('2026-27'); // 23:30 IST, 31 Mar
    expect(financialYear(new Date('2027-03-31T19:00:00Z'))).toBe('2027-28'); // 00:30 IST, 1 Apr
    expect(financialYear(new Date('2099-06-01T00:00:00Z'))).toBe('2099-00');
  });
});

describe('expiry', () => {
  it.each([
    ['08/27', { year: 2027, month: 8 }],
    ['8/2027', { year: 2027, month: 8 }],
    ['08-27', { year: 2027, month: 8 }],
    ['2027-08', { year: 2027, month: 8 }]
  ])('parses %j', (input, expected) => {
    expect(parseExpiry(input)).toEqual(expected);
  });

  it.each(['13/27', '00/27', 'abc', '2027/08/01'])('rejects %j', (input) => {
    expect(() => parseExpiry(input)).toThrow(RangeError);
  });

  it('allows sale until the last day of the expiry month', () => {
    const exp = { year: 2027, month: 8 };
    expect(isExpired(exp, '2027-08-31')).toBe(false);
    expect(isExpired(exp, '2027-09-01')).toBe(true);
    expect(isExpired({ year: 2026, month: 12 }, '2027-01-01')).toBe(true);
  });

  it('counts whole months to expiry', () => {
    expect(monthsToExpiry({ year: 2027, month: 8 }, '2027-05-15')).toBe(3);
    expect(monthsToExpiry({ year: 2027, month: 8 }, '2027-08-01')).toBe(0);
    expect(monthsToExpiry({ year: 2027, month: 8 }, '2027-09-01')).toBe(-1);
  });

  it('formats as printed on packs', () => {
    expect(formatExpiry({ year: 2027, month: 8 })).toBe('08/2027');
  });

  it('rejects malformed business dates', () => {
    expect(() => isExpired({ year: 2027, month: 8 }, '31-08-2027')).toThrow(RangeError);
  });
});

describe('ids', () => {
  it('generates time-ordered UUIDv7 values', () => {
    const a = newId();
    const b = newId();
    expect(isUuid(a)).toBe(true);
    expect(a[14]).toBe('7');
    expect(a < b).toBe(true);
    expect(isUuid('not-a-uuid')).toBe(false);
  });
});
