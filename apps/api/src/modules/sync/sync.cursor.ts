import { createHash } from 'node:crypto';
import { ErrorCode } from '@chemist/contracts';
import { badRequest } from '../../shared/errors.js';

/**
 * Position in the change feed: the last (txid, id) a device received. Opaque to clients (base64url).
 * Forging one gains nothing: the feed is read under the device's own shop (RLS), so at worst a device
 * re-reads or skips its own shop's changes.
 */
export interface FeedCursor {
  txid: bigint;
  id: bigint;
}

export const START_CURSOR: FeedCursor = { txid: 0n, id: 0n };

const MAX_XID8 = 2n ** 64n - 1n;
const MAX_BIGINT = 2n ** 63n - 1n;
const CURSOR_TEXT = /^1\.(\d{1,20})\.(\d{1,19})$/;

export function encodeCursor(c: FeedCursor): string {
  return Buffer.from(`1.${c.txid}.${c.id}`, 'utf8').toString('base64url');
}

export const invalidCursor = () => badRequest('cursor: not a valid sync cursor', undefined, ErrorCode.INVALID_CURSOR);

export function decodeCursor(value: string | undefined): FeedCursor {
  if (value === undefined) return START_CURSOR;
  const text = Buffer.from(value, 'base64url').toString('utf8');
  const m = CURSOR_TEXT.exec(text);
  if (!m) throw invalidCursor();
  const txid = BigInt(m[1]!);
  const id = BigInt(m[2]!);
  if (txid > MAX_XID8 || id > MAX_BIGINT) throw invalidCursor();
  // Re-encoding must give back the same string: rejects padding and non-canonical forms like leading zeros.
  if (encodeCursor({ txid, id }) !== value) throw invalidCursor();
  return { txid, id };
}

/** JSON with object keys sorted at every level, so the same command always hashes the same. */
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    const out = JSON.stringify(value);
    // undefined, functions and symbols have no JSON form; bigint throws in JSON.stringify.
    return out === undefined ? 'null' : out;
  }
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(',')}}`;
}

export function commandHash(type: string, payload: unknown): Uint8Array<ArrayBuffer> {
  return new Uint8Array(createHash('sha256').update(type).update('\n').update(canonicalJson(payload)).digest());
}
