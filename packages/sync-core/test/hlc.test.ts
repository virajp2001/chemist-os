import { HLC_PATTERN } from '@chemist/contracts';
import { describe, expect, it } from 'vitest';
import {
  HLC_MAX_PHYSICAL,
  HLC_MIN_PHYSICAL,
  HlcError,
  compareHlc,
  createHlc,
  encodeHlc,
  parseHlc
} from '../src/index.js';

const NODE = '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b';
const OTHER = '0190a1b2-c3d4-7e5f-8a9b-ffffffffffff';
const T0 = 1_767_225_600_000;

function fakeNow(start = T0): { now: () => number; set: (v: number) => void } {
  let value = start;
  return { now: () => value, set: (v) => (value = v) };
}

function expectHlcError(fn: () => unknown, code: string): void {
  try {
    fn();
  } catch (error) {
    expect(error).toBeInstanceOf(HlcError);
    expect((error as HlcError).code).toBe(code);
    return;
  }
  throw new Error('expected HlcError');
}

describe('encodeHlc / parseHlc', () => {
  it('round-trips and matches the contract pattern', () => {
    const encoded = encodeHlc({ physical: T0, counter: 3, node: NODE });
    expect(encoded).toBe(`${T0}-0003-${NODE}`);
    expect(HLC_PATTERN.test(encoded)).toBe(true);
    expect(parseHlc(encoded)).toEqual({ physical: T0, counter: 3, node: NODE });
  });

  it.each([
    '',
    'garbage',
    `${T0}-03-${NODE}`,
    `${T0}-0003-not-a-uuid`,
    `0999999999999-0000-${NODE}`,
    `${T0}-0003-${NODE.toUpperCase()}`,
    `${T0}-0003-------------------------------------`,
    ` ${T0}-0003-${NODE}`,
    `${T0}-0003-${NODE}x`
  ])('parse rejects %j', (value) => {
    expect(parseHlc(value)).toBeNull();
  });

  it('parse rejects non-strings', () => {
    expect(parseHlc(undefined)).toBeNull();
    expect(parseHlc(42)).toBeNull();
  });

  it('encode refuses out-of-range parts', () => {
    expectHlcError(() => encodeHlc({ physical: HLC_MIN_PHYSICAL - 1, counter: 0, node: NODE }), 'CLOCK_OUT_OF_RANGE');
    expectHlcError(() => encodeHlc({ physical: HLC_MAX_PHYSICAL + 1, counter: 0, node: NODE }), 'CLOCK_OUT_OF_RANGE');
    expectHlcError(() => encodeHlc({ physical: T0 + 0.5, counter: 0, node: NODE }), 'CLOCK_OUT_OF_RANGE');
    expectHlcError(() => encodeHlc({ physical: T0, counter: 10_000, node: NODE }), 'INVALID_HLC');
    expectHlcError(() => encodeHlc({ physical: T0, counter: -1, node: NODE }), 'INVALID_HLC');
    expectHlcError(() => encodeHlc({ physical: T0, counter: 0, node: 'x' }), 'INVALID_NODE_ID');
  });
});

describe('compareHlc', () => {
  it('orders by physical, then counter, then node', () => {
    const a = encodeHlc({ physical: T0, counter: 9, node: OTHER });
    const b = encodeHlc({ physical: T0 + 1, counter: 0, node: NODE });
    const c = encodeHlc({ physical: T0 + 1, counter: 1, node: NODE });
    const d = encodeHlc({ physical: T0 + 1, counter: 1, node: OTHER });
    expect(compareHlc(a, b)).toBe(-1);
    expect(compareHlc(b, c)).toBe(-1);
    expect(compareHlc(c, d)).toBe(-1);
    expect(compareHlc(d, a)).toBe(1);
    expect(compareHlc(c, c)).toBe(0);
  });

  it('agrees with plain string order on many random timestamps', () => {
    let seed = 7;
    const rand = (n: number): number => {
      seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;
      return seed % n;
    };
    const values = Array.from({ length: 300 }, () =>
      encodeHlc({
        physical: HLC_MIN_PHYSICAL + rand(1000) * 1_000_000_000 + rand(3),
        counter: rand(3) === 0 ? 9999 : rand(12),
        node: rand(2) === 0 ? NODE : OTHER
      })
    );
    const byString = [...values].sort();
    const byCompare = [...values].sort(compareHlc);
    expect(byCompare).toEqual(byString);
  });

  it('throws on malformed input', () => {
    expectHlcError(() => compareHlc('x', `${T0}-0000-${NODE}`), 'INVALID_HLC');
  });
});

describe('createHlc', () => {
  it('rejects a bad node id and a bad maxDriftMs', () => {
    expectHlcError(() => createHlc('not-a-uuid'), 'INVALID_NODE_ID');
    expectHlcError(() => createHlc(NODE.toUpperCase()), 'INVALID_NODE_ID');
    expect(() => createHlc(NODE, Date.now, { maxDriftMs: -1 })).toThrow(RangeError);
    expect(() => createHlc(NODE, Date.now, { maxDriftMs: Number.NaN })).toThrow(RangeError);
  });

  it('works with the real clock by default', () => {
    const clock = createHlc(NODE);
    const a = clock.tick();
    const b = clock.tick();
    expect(HLC_PATTERN.test(a)).toBe(true);
    expect(a < b).toBe(true);
  });

  it('uses wall time and resets the counter when time moves forward', () => {
    const time = fakeNow();
    const clock = createHlc(NODE, time.now);
    expect(clock.last()).toBeNull();
    expect(clock.tick()).toBe(`${T0}-0000-${NODE}`);
    expect(clock.tick()).toBe(`${T0}-0001-${NODE}`);
    time.set(T0 + 5);
    expect(clock.tick()).toBe(`${T0 + 5}-0000-${NODE}`);
    expect(clock.last()).toBe(`${T0 + 5}-0000-${NODE}`);
  });

  it('stays monotonic when the device clock goes backwards', () => {
    const time = fakeNow();
    const clock = createHlc(NODE, time.now);
    const seen: string[] = [clock.tick()];
    time.set(T0 - 60_000);
    seen.push(clock.tick(), clock.tick());
    time.set(1000); // battery died: clock reset to 1970
    seen.push(clock.tick());
    time.set(Number.NaN);
    seen.push(clock.tick());
    for (let i = 1; i < seen.length; i += 1) expect(compareHlc(seen[i - 1]!, seen[i]!)).toBe(-1);
    expect(parseHlc(seen.at(-1))!.physical).toBe(T0);
  });

  it('advances physical time by 1 ms when the counter overflows', () => {
    const clock = createHlc(NODE, () => T0, { last: `${T0}-9998-${OTHER}` });
    expect(clock.tick()).toBe(`${T0}-9999-${NODE}`);
    expect(clock.tick()).toBe(`${T0 + 1}-0000-${NODE}`);
    expect(clock.tick()).toBe(`${T0 + 1}-0001-${NODE}`);
  });

  it('restores from a persisted value and never goes below it', () => {
    const clock = createHlc(NODE, () => T0 - 1000, { last: `${T0}-0042-${NODE}` });
    expect(clock.last()).toBe(`${T0}-0042-${NODE}`);
    expect(clock.tick()).toBe(`${T0}-0043-${NODE}`);
    expectHlcError(() => createHlc(NODE, () => T0, { last: 'junk' }), 'INVALID_HLC');
    expect(createHlc(NODE, () => T0, { last: null }).last()).toBeNull();
  });

  it('refuses to start from a clock outside 2001..2286', () => {
    expectHlcError(() => createHlc(NODE, () => 1000).tick(), 'CLOCK_OUT_OF_RANGE');
    expectHlcError(() => createHlc(NODE, () => Number.NaN).tick(), 'CLOCK_OUT_OF_RANGE');
    expectHlcError(() => createHlc(NODE, () => HLC_MAX_PHYSICAL + 1).tick(), 'CLOCK_OUT_OF_RANGE');
    const atEnd = createHlc(NODE, () => HLC_MAX_PHYSICAL, { last: `${HLC_MAX_PHYSICAL}-9999-${NODE}` });
    expectHlcError(() => atEnd.tick(), 'CLOCK_OUT_OF_RANGE');
    expect(atEnd.last()).toBe(`${HLC_MAX_PHYSICAL}-9999-${NODE}`);
  });

  it('floors fractional wall time', () => {
    expect(createHlc(NODE, () => T0 + 0.9).tick()).toBe(`${T0}-0000-${NODE}`);
  });

  describe('receive', () => {
    it('jumps forward to a remote time ahead of ours', () => {
      const clock = createHlc(NODE, () => T0);
      clock.tick();
      expect(clock.receive(`${T0 + 500}-0007-${OTHER}`)).toBe(`${T0 + 500}-0008-${NODE}`);
      expect(clock.tick()).toBe(`${T0 + 500}-0009-${NODE}`);
    });

    it('takes the larger counter when physical times are equal', () => {
      const clock = createHlc(NODE, () => T0);
      clock.tick();
      clock.tick(); // T0-0001
      expect(clock.receive(`${T0}-0005-${OTHER}`)).toBe(`${T0}-0006-${NODE}`);
      expect(clock.receive(`${T0}-0002-${OTHER}`)).toBe(`${T0}-0007-${NODE}`);
    });

    it('keeps local time when the remote is behind', () => {
      const time = fakeNow();
      const clock = createHlc(NODE, time.now);
      clock.tick();
      expect(clock.receive(`${T0 - 10_000}-0099-${OTHER}`)).toBe(`${T0}-0001-${NODE}`);
      time.set(T0 + 10);
      expect(clock.receive(`${T0 - 10_000}-0099-${OTHER}`)).toBe(`${T0 + 10}-0000-${NODE}`);
    });

    it('returns a value greater than both inputs', () => {
      const clock = createHlc(NODE, () => T0);
      const local = clock.tick();
      const remote = `${T0 + 3}-0004-${OTHER}`;
      const merged = clock.receive(remote);
      expect(compareHlc(merged, local)).toBe(1);
      expect(compareHlc(merged, remote)).toBe(1);
    });

    it('handles counter overflow while merging', () => {
      const clock = createHlc(NODE, () => T0);
      expect(clock.receive(`${T0}-9999-${OTHER}`)).toBe(`${T0 + 1}-0000-${NODE}`);
    });

    it('refuses a remote clock too far ahead and leaves state unchanged', () => {
      const clock = createHlc(NODE, () => T0, { maxDriftMs: 60_000 });
      const before = clock.tick();
      expectHlcError(() => clock.receive(`${T0 + 60_001}-0000-${OTHER}`), 'DRIFT_EXCEEDED');
      expect(clock.last()).toBe(before);
      expect(clock.receive(`${T0 + 60_000}-0000-${OTHER}`)).toBe(`${T0 + 60_000}-0001-${NODE}`);
    });

    it('uses a 24 h drift limit by default', () => {
      const clock = createHlc(NODE, () => T0);
      expectHlcError(() => clock.receive(`${T0 + 86_400_001}-0000-${OTHER}`), 'DRIFT_EXCEEDED');
      expect(clock.receive(`${T0 + 86_400_000}-0000-${OTHER}`)).toMatch(new RegExp(`^${T0 + 86_400_000}-`));
    });

    it('rejects a malformed remote value', () => {
      const clock = createHlc(NODE, () => T0);
      expectHlcError(() => clock.receive('nope'), 'INVALID_HLC');
      expect(clock.last()).toBeNull();
    });
  });
});
