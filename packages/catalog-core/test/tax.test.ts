import { describe, expect, it } from 'vitest';
import { CatalogDataConflictError, resolveGstRate, type GstRateRow } from '../src/index.js';

const BRAND = '00000000-0000-4000-8000-000000000001';
const OTHER = '00000000-0000-4000-8000-000000000002';
const ON = '2026-06-01';

function rate(hsn: string, gstRateBp: number, over: Partial<GstRateRow> = {}): GstRateRow {
  return { brandProductId: null, hsn, gstRateBp, effectiveFrom: '2026-01-01', effectiveTo: null, ...over };
}

const resolve = (rates: GstRateRow[], hsn: string | null = '30049099', on = ON) =>
  resolveGstRate({ brandId: BRAND, hsn, on, rates });

describe('resolveGstRate', () => {
  it('brand-specific rate beats any HSN rate', () => {
    expect(
      resolve([rate('30049099', 1200), rate('3004', 1800), rate('30049099', 500, { brandProductId: BRAND })])
    ).toBe(500);
  });

  it('a brand-specific rate applies even without an HSN', () => {
    expect(resolve([rate('3004', 1200, { brandProductId: BRAND })], null)).toBe(1200);
    expect(resolve([rate('3004', 1200)], null)).toBeNull();
  });

  it("another brand's rate is ignored", () => {
    expect(resolve([rate('3004', 1200), rate('30049099', 500, { brandProductId: OTHER })])).toBe(1200);
  });

  it.each<[string, GstRateRow[], number]>([
    ['8 beats 6 and 4', [rate('3004', 1800), rate('300490', 1200), rate('30049099', 500)], 500],
    ['6 beats 4', [rate('3004', 1800), rate('300490', 1200)], 1200],
    ['4 alone', [rate('3004', 1200)], 1200],
    ['non-matching longer prefix ignored', [rate('3004', 1200), rate('300420', 500), rate('30049011', 0)], 1200]
  ])('longest HSN prefix: %s', (_name, rates, expected) => {
    expect(resolve(rates)).toBe(expected);
  });

  it('a zero rate is a real rate, not "none"', () => {
    expect(resolve([rate('3004', 0)])).toBe(0);
  });

  it('ignores expired and future rows; effectiveTo exclusive', () => {
    const rows = [
      rate('3004', 1200, { effectiveTo: '2026-06-01' }),
      rate('3004', 500, { effectiveFrom: '2026-06-01' }),
      rate('30049099', 0, { effectiveFrom: '2027-01-01' })
    ];
    expect(resolve(rows, '30049099', '2026-05-31')).toBe(1200);
    expect(resolve(rows, '30049099', '2026-06-01')).toBe(500);
    expect(resolve(rows, '30049099', '2027-01-01')).toBe(0);
  });

  it('an expired brand rate falls back to HSN', () => {
    expect(resolve([rate('3004', 1200), rate('3004', 500, { brandProductId: BRAND, effectiveTo: '2026-03-01' })])).toBe(
      1200
    );
  });

  it('none → null (caller refuses to bill)', () => {
    expect(resolve([])).toBeNull();
    expect(resolve([rate('3005', 1200)])).toBeNull();
    expect(resolve([rate('3004', 1200, { effectiveFrom: '2027-01-01' })])).toBeNull();
  });

  it('tie at the same HSN specificity throws', () => {
    expect(() => resolve([rate('300490', 1200), rate('300490', 500)])).toThrow(CatalogDataConflictError);
    expect(() => resolve([rate('3004', 1200), rate('3004', 1200)])).toThrow(CatalogDataConflictError);
  });

  it('a tie at a less specific level does not matter when a longer prefix wins', () => {
    expect(resolve([rate('3004', 1200), rate('3004', 1800), rate('30049099', 500)])).toBe(500);
  });

  it('two brand-specific rates in force throw', () => {
    const rows = [rate('3004', 500, { brandProductId: BRAND }), rate('3004', 1200, { brandProductId: BRAND })];
    try {
      resolve(rows);
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(CatalogDataConflictError);
      expect((error as CatalogDataConflictError).code).toBe('CATALOG_DATA_CONFLICT');
      expect((error as Error).name).toBe('CatalogDataConflictError');
    }
  });

  it.each([-1, 2801, 5.5, Number.NaN, Number.POSITIVE_INFINITY])('rejects gstRateBp %s', (bp) => {
    expect(() => resolve([rate('3004', bp)])).toThrow(RangeError);
  });

  it('accepts the edges 0 and 2800', () => {
    expect(resolve([rate('3004', 2800)])).toBe(2800);
  });

  it.each(['300', '30049', '3004909', '300490991', 'ABCD', ''])('rejects HSN %j', (hsn) => {
    expect(() => resolve([], hsn)).toThrow(TypeError);
    expect(() => resolve([rate(hsn, 500)])).toThrow(TypeError);
  });

  it('validates the date', () => {
    expect(() => resolve([], '3004', '2026-02-30')).toThrow(TypeError);
    expect(() => resolve([rate('3004', 500, { effectiveFrom: 'x' })])).toThrow(TypeError);
  });
});
