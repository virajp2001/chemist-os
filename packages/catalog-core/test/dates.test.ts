import { describe, expect, it } from 'vitest';
import { assertIsoDate, isEffective, isIsoDate } from '../src/index.js';

describe('isIsoDate', () => {
  it.each(['2026-01-01', '2024-02-29', '2026-12-31', '1900-01-01'])('accepts %s', (d) => {
    expect(isIsoDate(d)).toBe(true);
  });

  it.each([
    '2026-02-29',
    '2026-02-30',
    '2026-04-31',
    '2026-13-01',
    '2026-00-10',
    '2026-01-00',
    '26-01-01',
    '2026-1-1',
    '2026-01-01T00:00:00Z',
    ' 2026-01-01',
    '1899-12-31',
    '',
    20260101,
    null,
    undefined
  ])('rejects %s', (d) => {
    expect(isIsoDate(d)).toBe(false);
  });

  it('assertIsoDate throws a TypeError naming the field', () => {
    expect(() => assertIsoDate('2026-02-30', 'effectiveFrom')).toThrow(
      new TypeError('effectiveFrom must be an ISO date (YYYY-MM-DD)')
    );
    expect(() => assertIsoDate('x')).toThrow(TypeError);
    expect(() => assertIsoDate('2026-02-28')).not.toThrow();
  });
});

describe('isEffective', () => {
  const window = { effectiveFrom: '2026-04-01', effectiveTo: '2026-10-01' };

  it.each([
    ['2026-03-31', false, 'day before start'],
    ['2026-04-01', true, 'start is inclusive'],
    ['2026-06-15', true, 'inside'],
    ['2026-09-30', true, 'last day'],
    ['2026-10-01', false, 'end is exclusive'],
    ['2027-01-01', false, 'after end']
  ])('%s → %s (%s)', (on, expected) => {
    expect(isEffective(window, on)).toBe(expected);
  });

  it('open-ended window stays in force', () => {
    expect(isEffective({ effectiveFrom: '2026-04-01', effectiveTo: null }, '2099-12-31')).toBe(true);
    expect(isEffective({ effectiveFrom: '2026-04-01', effectiveTo: null }, '2026-03-31')).toBe(false);
  });

  it('an empty or inverted window is never in force', () => {
    expect(isEffective({ effectiveFrom: '2026-04-01', effectiveTo: '2026-04-01' }, '2026-04-01')).toBe(false);
    expect(isEffective({ effectiveFrom: '2026-04-02', effectiveTo: '2026-04-01' }, '2026-04-01')).toBe(false);
  });

  it('validates every date', () => {
    expect(() => isEffective(window, '2026-4-1')).toThrow(TypeError);
    expect(() => isEffective({ effectiveFrom: 'soon', effectiveTo: null }, '2026-04-01')).toThrow(TypeError);
    expect(() => isEffective({ effectiveFrom: '2026-04-01', effectiveTo: '2026-02-30' }, '2026-04-01')).toThrow(
      TypeError
    );
  });
});
