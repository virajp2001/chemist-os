import { describe, expect, it } from 'vitest';
import { gstinCheckChar, isInIndia, isValidPincode, normalizeGstin, normalizeLicenceNo } from '../src/shop.js';

describe('GSTIN', () => {
  it('accepts the format example used in GST documentation', () => {
    expect(normalizeGstin('27AAPFU0939F1ZV')).toBe('27AAPFU0939F1ZV');
  });

  it('normalises case and spaces', () => {
    expect(normalizeGstin(' 27aapfu0939f1zv ')).toBe('27AAPFU0939F1ZV');
  });

  it('rejects a GSTIN with any single character changed (check character catches typos)', () => {
    const valid = '27AAPFU0939F1ZV';
    for (let i = 0; i < 14; i++) {
      const c = valid[i]!;
      const replacement = /[0-9]/.test(c) ? String((Number(c) + 1) % 10) : c === 'Z' ? 'A' : 'Z';
      const typo = valid.slice(0, i) + replacement + valid.slice(i + 1);
      expect(normalizeGstin(typo), typo).toBeNull();
    }
  });

  it('computes check characters consistently', () => {
    const base = '09ABCDE1234F1Z';
    expect(normalizeGstin(base + gstinCheckChar(base))).toBe(base + gstinCheckChar(base));
  });

  it.each(['27AAPFU0939F1Z', '27AAPFU0939F1XV', 'AAAPFU0939F1ZV1', ''])('rejects malformed %s', (g) => {
    expect(normalizeGstin(g)).toBeNull();
  });
});

describe('pincode', () => {
  it.each([
    ['221001', true],
    ['110001', true],
    ['021001', false],
    ['22100', false],
    ['22100a', false]
  ])('%s → %s', (pin, ok) => {
    expect(isValidPincode(pin)).toBe(ok);
  });
});

describe('isInIndia', () => {
  it('accepts Varanasi and Port Blair, rejects swapped or zero coordinates', () => {
    expect(isInIndia(25.3176, 82.9739)).toBe(true);
    expect(isInIndia(11.6234, 92.7265)).toBe(true);
    expect(isInIndia(82.9739, 25.3176)).toBe(false);
    expect(isInIndia(0, 0)).toBe(false);
  });
});

describe('normalizeLicenceNo', () => {
  it('makes differently typed copies of one licence identical', () => {
    expect(normalizeLicenceNo(' up-70 / 20 / 1234 ')).toBe('UP-70/20/1234');
    expect(normalizeLicenceNo('UP-70/20/1234')).toBe('UP-70/20/1234');
    expect(normalizeLicenceNo('ret  20b  55')).toBe('RET 20B 55');
  });
});
