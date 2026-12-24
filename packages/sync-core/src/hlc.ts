import { HLC_PATTERN } from '@chemist/contracts';

/**
 * Hybrid logical clock (HLC).
 *
 * Encoded as `<physical ms, 13 digits>-<counter, 4 digits>-<node id>` (see `HLC_PATTERN` in the contract), so plain
 * string comparison gives the same order as `compareHlc`.
 *
 * Guarantees of one clock instance:
 * - Every `tick()` / `receive()` returns a value strictly greater than every value it returned before, even when the
 *   device clock jumps backwards (cheap phones often lose the time when the battery dies).
 * - When the counter would pass 9999 in one millisecond, physical time is advanced by 1 ms and the counter resets.
 * - Physical time always stays 13 digits (2001-09-09 .. 2286-11-20); anything outside is an `HlcError`.
 *
 * Persist `last()` (for example after each enqueue) and pass it back as `options.last` on the next app start, so the
 * clock stays monotonic across restarts too.
 */

/** Smallest 13-digit millisecond value: 2001-09-09T01:46:40Z. */
export const HLC_MIN_PHYSICAL = 1_000_000_000_000;
/** Largest 13-digit millisecond value: 2286-11-20T17:46:39.999Z. */
export const HLC_MAX_PHYSICAL = 9_999_999_999_999;
export const HLC_MAX_COUNTER = 9999;
/** Default largest amount a remote clock may be ahead of ours before `receive` refuses it: 24 hours. */
export const HLC_DEFAULT_MAX_DRIFT_MS = 24 * 60 * 60 * 1000;

const NODE_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export type HlcErrorCode = 'INVALID_NODE_ID' | 'INVALID_HLC' | 'CLOCK_OUT_OF_RANGE' | 'DRIFT_EXCEEDED';

export class HlcError extends Error {
  override readonly name = 'HlcError';
  constructor(
    readonly code: HlcErrorCode,
    message: string
  ) {
    super(message);
  }
}

export interface HlcTimestamp {
  /** Milliseconds since the Unix epoch, 13 digits. */
  physical: number;
  /** 0..9999: orders events inside the same millisecond. */
  counter: number;
  /** Lower-case UUID of the device (or server) that produced the timestamp. */
  node: string;
}

export interface HlcClock {
  /** Timestamp for a local event, e.g. a new outbox op. */
  tick(): string;
  /**
   * Merge a timestamp seen from another node and return a new local timestamp greater than both.
   * Throws `HlcError('INVALID_HLC')` for malformed input and `HlcError('DRIFT_EXCEEDED')` when the remote physical
   * time is more than `maxDriftMs` ahead of ours; in both cases the clock state is left unchanged, so one bad peer
   * cannot drag this device's clock into the future.
   */
  receive(remote: string): string;
  /** The last value returned, or null if none yet. Persist it to stay monotonic across restarts. */
  last(): string | null;
}

export interface HlcOptions {
  /** See `HLC_DEFAULT_MAX_DRIFT_MS`. */
  maxDriftMs?: number;
  /** A value previously returned by `last()` (any node id); the clock never goes below it. */
  last?: string | null;
}

function isValidPhysical(value: number): boolean {
  return Number.isInteger(value) && value >= HLC_MIN_PHYSICAL && value <= HLC_MAX_PHYSICAL;
}

function isValidCounter(value: number): boolean {
  return Number.isInteger(value) && value >= 0 && value <= HLC_MAX_COUNTER;
}

export function isValidNodeId(value: string): boolean {
  return NODE_ID_PATTERN.test(value);
}

export function encodeHlc(ts: HlcTimestamp): string {
  if (!isValidPhysical(ts.physical)) {
    throw new HlcError('CLOCK_OUT_OF_RANGE', 'HLC physical time is outside the 13-digit range');
  }
  if (!isValidCounter(ts.counter)) {
    throw new HlcError('INVALID_HLC', 'HLC counter must be an integer 0..9999');
  }
  if (!isValidNodeId(ts.node)) {
    throw new HlcError('INVALID_NODE_ID', 'HLC node id must be a lower-case UUID');
  }
  return `${ts.physical}-${String(ts.counter).padStart(4, '0')}-${ts.node}`;
}

/** Parse an encoded HLC. Returns null for anything that is not a valid encoding. */
export function parseHlc(value: unknown): HlcTimestamp | null {
  if (typeof value !== 'string') return null;
  const match = HLC_PATTERN.exec(value);
  if (!match) return null;
  const [, physicalText, counterText, node] = match;
  if (physicalText === undefined || counterText === undefined || node === undefined) return null;
  const physical = Number(physicalText);
  const counter = Number(counterText);
  if (!isValidPhysical(physical) || !isValidCounter(counter) || !isValidNodeId(node)) return null;
  return { physical, counter, node };
}

/**
 * Total order: physical, then counter, then node id. Returns -1, 0 or 1.
 * Throws `HlcError('INVALID_HLC')` if either side is malformed.
 */
export function compareHlc(a: string, b: string): -1 | 0 | 1 {
  const left = parseHlc(a);
  const right = parseHlc(b);
  if (!left || !right) throw new HlcError('INVALID_HLC', 'cannot compare a malformed HLC');
  if (left.physical !== right.physical) return left.physical < right.physical ? -1 : 1;
  if (left.counter !== right.counter) return left.counter < right.counter ? -1 : 1;
  if (left.node !== right.node) return left.node < right.node ? -1 : 1;
  return 0;
}

export function createHlc(nodeId: string, now: () => number = Date.now, options: HlcOptions = {}): HlcClock {
  if (!isValidNodeId(nodeId)) {
    throw new HlcError('INVALID_NODE_ID', 'HLC node id must be a lower-case UUID');
  }
  const maxDriftMs = options.maxDriftMs ?? HLC_DEFAULT_MAX_DRIFT_MS;
  if (!Number.isFinite(maxDriftMs) || maxDriftMs < 0) {
    throw new RangeError('maxDriftMs must be a non-negative finite number');
  }

  let physical = 0;
  let counter = -1;
  let lastEncoded: string | null = null;

  if (options.last !== undefined && options.last !== null) {
    const restored = parseHlc(options.last);
    if (!restored) throw new HlcError('INVALID_HLC', 'options.last is not a valid HLC');
    physical = restored.physical;
    counter = restored.counter;
  }

  /** Wall time as an integer, or null when the device clock is unusable (NaN, Infinity). */
  function wallClock(): number | null {
    const value = now();
    return Number.isFinite(value) ? Math.floor(value) : null;
  }

  function commit(nextPhysical: number, nextCounter: number): string {
    let p = nextPhysical;
    let c = nextCounter;
    if (c > HLC_MAX_COUNTER) {
      p += 1;
      c = 0;
    }
    if (p < HLC_MIN_PHYSICAL || p > HLC_MAX_PHYSICAL) {
      throw new HlcError(
        'CLOCK_OUT_OF_RANGE',
        'device clock is outside 2001..2286 and there is no earlier HLC to continue from'
      );
    }
    const encoded = encodeHlc({ physical: p, counter: c, node: nodeId });
    physical = p;
    counter = c;
    lastEncoded = encoded;
    return encoded;
  }

  return {
    tick(): string {
      const wall = wallClock() ?? physical;
      const nextPhysical = Math.max(physical, wall);
      return commit(nextPhysical, nextPhysical === physical ? counter + 1 : 0);
    },

    receive(remote: string): string {
      const parsed = parseHlc(remote);
      if (!parsed) throw new HlcError('INVALID_HLC', 'remote HLC is malformed');
      const wall = wallClock() ?? physical;
      const local = Math.max(physical, wall);
      if (parsed.physical - local > maxDriftMs) {
        throw new HlcError('DRIFT_EXCEEDED', 'remote HLC is too far ahead of the local clock');
      }
      const nextPhysical = Math.max(local, parsed.physical);
      let nextCounter: number;
      if (nextPhysical === physical && nextPhysical === parsed.physical) {
        nextCounter = Math.max(counter, parsed.counter) + 1;
      } else if (nextPhysical === physical) {
        nextCounter = counter + 1;
      } else if (nextPhysical === parsed.physical) {
        nextCounter = parsed.counter + 1;
      } else {
        nextCounter = 0;
      }
      return commit(nextPhysical, nextCounter);
    },

    last(): string | null {
      return lastEncoded ?? (options.last ? options.last : null);
    }
  };
}
