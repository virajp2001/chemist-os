import type { SyncChange } from '@chemist/contracts';
import { describe, expect, it } from 'vitest';
import { changeKey, compareVersions, isValidVersion, latestPerEntity, shouldApply } from '../src/index.js';

function change(
  entity: SyncChange['entity'],
  id: string,
  version: string,
  op: SyncChange['op'] = 'UPSERT'
): SyncChange {
  return { entity, id, version, op, data: op === 'DELETE' ? null : { v: version } };
}

/** 2^53 + 1: not representable as a JS number. */
const BEYOND_SAFE = '9007199254740993';
const SAFE_NEIGHBOUR = '9007199254740992';

describe('compareVersions', () => {
  it('compares numerically, not as strings', () => {
    expect(compareVersions('9', '10')).toBe(-1);
    expect(compareVersions('10', '9')).toBe(1);
    expect(compareVersions('007', '7')).toBe(0);
  });

  it('is exact beyond 2^53', () => {
    expect(Number(BEYOND_SAFE)).toBe(Number(SAFE_NEIGHBOUR)); // why numbers must not be used
    expect(compareVersions(BEYOND_SAFE, SAFE_NEIGHBOUR)).toBe(1);
    expect(compareVersions('9223372036854775807', '9223372036854775806')).toBe(1);
  });

  it.each(['', '-1', '1.5', 'abc', '12345678901234567890', ' 1'])('rejects %j', (bad) => {
    expect(isValidVersion(bad)).toBe(false);
    expect(() => compareVersions(bad, '1')).toThrow(RangeError);
    expect(() => compareVersions('1', bad)).toThrow(RangeError);
  });

  it('isValidVersion rejects non-strings', () => {
    expect(isValidVersion(5)).toBe(false);
  });
});

describe('shouldApply', () => {
  it('applies anything to a row never seen', () => {
    expect(shouldApply(undefined, '1')).toBe(true);
    expect(shouldApply(null, '1')).toBe(true);
    expect(() => shouldApply(undefined, 'x')).toThrow(RangeError);
  });

  it('applies only strictly newer versions', () => {
    expect(shouldApply('5', '6')).toBe(true);
    expect(shouldApply('5', '5')).toBe(false);
    expect(shouldApply('5', '4')).toBe(false);
    expect(shouldApply(SAFE_NEIGHBOUR, BEYOND_SAFE)).toBe(true);
    expect(shouldApply(BEYOND_SAFE, SAFE_NEIGHBOUR)).toBe(false);
  });

  it('ignores a stale UPSERT that arrives after a DELETE tombstone', () => {
    const stored = new Map<string, string>();
    const rows = new Map<string, unknown>();
    const apply = (c: SyncChange): void => {
      const key = changeKey(c);
      if (!shouldApply(stored.get(key), c.version)) return;
      stored.set(key, c.version);
      if (c.op === 'DELETE') rows.delete(key);
      else rows.set(key, c.data);
    };
    apply(change('pharmacist', 'p1', '10', 'DELETE'));
    apply(change('pharmacist', 'p1', '9'));
    expect(rows.has(changeKey({ entity: 'pharmacist', id: 'p1' }))).toBe(false);
    apply(change('pharmacist', 'p1', '11'));
    expect(rows.get(changeKey({ entity: 'pharmacist', id: 'p1' }))).toEqual({ v: '11' });
  });
});

describe('changeKey', () => {
  it('separates entities with the same id', () => {
    expect(changeKey({ entity: 'shop', id: 'a' })).not.toBe(changeKey({ entity: 'membership', id: 'a' }));
  });
});

describe('latestPerEntity', () => {
  it('keeps the newest change per row, in order of first appearance', () => {
    const page = [
      change('shop', 's1', '3'),
      change('membership', 'm1', '1'),
      change('shop', 's1', '2'), // older write arriving later in the page
      change('pharmacist', 'p1', '5'),
      change('shop', 's1', '4', 'DELETE'),
      change('membership', 'm1', '1') // same version replayed
    ];
    expect(latestPerEntity(page)).toEqual([
      change('shop', 's1', '4', 'DELETE'),
      change('membership', 'm1', '1'),
      change('pharmacist', 'p1', '5')
    ]);
  });

  it('treats the same id in different entities as different rows', () => {
    const page = [change('shop', 'x', '1'), change('drug_licence', 'x', '1')];
    expect(latestPerEntity(page)).toEqual(page);
  });

  it('compares big versions exactly', () => {
    const page = [change('shop', 's1', BEYOND_SAFE), change('shop', 's1', SAFE_NEIGHBOUR)];
    expect(latestPerEntity(page)).toEqual([change('shop', 's1', BEYOND_SAFE)]);
  });

  it('returns a new array and handles an empty page', () => {
    const page = [change('shop', 's1', '1')];
    expect(latestPerEntity(page)).not.toBe(page);
    expect(latestPerEntity([])).toEqual([]);
  });
});
