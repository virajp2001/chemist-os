import { describe, expect, it } from 'vitest';
import {
  formatINR,
  paiseToRupeesString,
  percentOf,
  proRataPrice,
  rupeesToPaise,
  splitInclusiveGst
} from '../src/index.js';

describe('rupeesToPaise', () => {
  it.each([
    ['1,234.50', 123450],
    ['12', 1200],
    [12.5, 1250],
    ['0.1', 10],
    [' 7.05 ', 705],
    ['-5.05', -505]
  ])('parses %j as %i paise', (input, expected) => {
    expect(rupeesToPaise(input)).toBe(expected);
  });

  it.each(['1.234', 'abc', '', '1.2.3', '₹10'])('rejects %j', (input) => {
    expect(() => rupeesToPaise(input)).toThrow(RangeError);
  });

  it('rejects float noise instead of silently rounding it', () => {
    expect(() => rupeesToPaise(0.1 + 0.2)).toThrow(RangeError);
  });
});

describe('paiseToRupeesString / formatINR', () => {
  it('formats plain decimals', () => {
    expect(paiseToRupeesString(123456)).toBe('1234.56');
    expect(paiseToRupeesString(5)).toBe('0.05');
    expect(paiseToRupeesString(-505)).toBe('-5.05');
  });

  it('uses Indian digit grouping', () => {
    expect(formatINR(12345678)).toBe('₹1,23,456.78');
  });

  it('refuses non-integer paise', () => {
    expect(() => paiseToRupeesString(10.5)).toThrow(RangeError);
  });
});

describe('percentOf', () => {
  it('rounds half up to the paisa', () => {
    expect(percentOf(1000, 500)).toBe(50);
    expect(percentOf(1999, 500)).toBe(100); // 99.95
    expect(percentOf(-1999, 500)).toBe(-100);
  });
});

describe('splitInclusiveGst', () => {
  it('splits a 5% MRP-inclusive amount into taxable value and CGST/SGST', () => {
    expect(splitInclusiveGst(10500, 500)).toEqual({ taxable: 10000, tax: 500, cgst: 250, sgst: 250, igst: 0 });
    expect(splitInclusiveGst(10000, 500)).toEqual({ taxable: 9524, tax: 476, cgst: 238, sgst: 238, igst: 0 });
  });

  it('gives the odd paisa to SGST', () => {
    expect(splitInclusiveGst(105, 500)).toEqual({ taxable: 100, tax: 5, cgst: 2, sgst: 3, igst: 0 });
  });

  it('handles nil-rated medicines and inter-state IGST', () => {
    expect(splitInclusiveGst(5000, 0)).toEqual({ taxable: 5000, tax: 0, cgst: 0, sgst: 0, igst: 0 });
    expect(splitInclusiveGst(11800, 1800, true)).toEqual({ taxable: 10000, tax: 1800, cgst: 0, sgst: 0, igst: 1800 });
  });

  it('always adds back up to the gross amount', () => {
    for (const rate of [0, 500, 1200, 1800]) {
      for (let gross = 1; gross < 5000; gross += 37) {
        const s = splitInclusiveGst(gross, rate);
        expect(s.taxable + s.tax).toBe(gross);
        expect(s.cgst + s.sgst).toBe(s.tax);
      }
    }
  });

  it('rejects negative or fractional rates', () => {
    expect(() => splitInclusiveGst(100, -1)).toThrow(RangeError);
    expect(() => splitInclusiveGst(100, 5.5)).toThrow(RangeError);
  });
});

describe('proRataPrice (loose sale)', () => {
  it('prices loose units pro rata', () => {
    expect(proRataPrice(3550, 10, 3)).toBe(1065);
  });

  it('rounds down so a loose sale never exceeds pro-rata MRP', () => {
    expect(proRataPrice(1000, 3, 1)).toBe(333);
    for (let units = 0; units <= 15; units++) {
      expect(proRataPrice(1999, 15, units)).toBeLessThanOrEqual((1999 * units) / 15);
    }
  });

  it('charges exactly the pack price for a full pack', () => {
    expect(proRataPrice(1000, 3, 3)).toBe(1000);
  });

  it('rejects invalid pack sizes and quantities', () => {
    expect(() => proRataPrice(1000, 0, 1)).toThrow(RangeError);
    expect(() => proRataPrice(1000, 10, -1)).toThrow(RangeError);
    expect(() => proRataPrice(1000, 10, 1.5)).toThrow(RangeError);
  });
});
