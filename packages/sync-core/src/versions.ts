import type { SyncChange } from '@chemist/contracts';

/**
 * Row versions in the pull feed are decimal strings of up to 19 digits (a Postgres bigint), so they can be larger
 * than `Number.MAX_SAFE_INTEGER` and must be compared as BigInt, never as numbers or strings.
 */
const VERSION_PATTERN = /^\d{1,19}$/;

export function isValidVersion(value: unknown): value is string {
  return typeof value === 'string' && VERSION_PATTERN.test(value);
}

/** Compare two row versions numerically. Returns -1, 0 or 1. Throws `RangeError` for a malformed version. */
export function compareVersions(a: string, b: string): -1 | 0 | 1 {
  if (!isValidVersion(a) || !isValidVersion(b)) throw new RangeError('row version must be 1..19 decimal digits');
  const left = BigInt(a);
  const right = BigInt(b);
  if (left === right) return 0;
  return left < right ? -1 : 1;
}

/**
 * Should an incoming change be applied over what the device has stored for the same (entity, id)?
 * `storedVersion` is the version of the row or its DELETE tombstone, or undefined if the device has never seen the
 * row. True only when the incoming version is strictly greater, so replays and stale (out-of-order) writes are no-ops.
 */
export function shouldApply(storedVersion: string | undefined | null, incoming: string): boolean {
  if (storedVersion === undefined || storedVersion === null) {
    if (!isValidVersion(incoming)) throw new RangeError('row version must be 1..19 decimal digits');
    return true;
  }
  return compareVersions(incoming, storedVersion) > 0;
}

/** Key that identifies one row across entities, e.g. for a Map of stored versions. */
export function changeKey(change: Pick<SyncChange, 'entity' | 'id'>): string {
  return `${change.entity}\u0000${change.id}`;
}

/**
 * Collapse a page of changes to the newest version per (entity, id). Order is preserved by first appearance of each
 * row, so rows still apply in feed order; each row carries its highest-version change. On equal versions the first
 * one wins. Does not replace `shouldApply`: a newer version may already be stored from an earlier page.
 */
export function latestPerEntity(changes: readonly SyncChange[]): SyncChange[] {
  const index = new Map<string, number>();
  const result: SyncChange[] = [];
  for (const change of changes) {
    const key = changeKey(change);
    const at = index.get(key);
    if (at === undefined) {
      index.set(key, result.length);
      result.push(change);
      continue;
    }
    const current = result[at];
    if (current && compareVersions(change.version, current.version) > 0) result[at] = change;
  }
  return result;
}
