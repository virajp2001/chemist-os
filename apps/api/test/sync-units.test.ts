import { describe, expect, it } from 'vitest';
import { ErrorCode } from '@chemist/contracts';
import {
  canonicalJson,
  commandHash,
  decodeCursor,
  encodeCursor,
  START_CURSOR
} from '../src/modules/sync/sync.cursor.js';
import { AppError } from '../src/shared/errors.js';

const b64 = (text: string) => Buffer.from(text, 'utf8').toString('base64url');

describe('feed cursor', () => {
  it('round-trips, including the largest xid8 and bigint values', () => {
    for (const c of [
      { txid: 1n, id: 1n },
      { txid: 2n ** 64n - 1n, id: 2n ** 63n - 1n },
      { txid: 123456789n, id: 42n }
    ]) {
      expect(decodeCursor(encodeCursor(c))).toEqual(c);
    }
    expect(decodeCursor(undefined)).toEqual(START_CURSOR);
  });

  it.each([
    ['garbage', 'not-a-cursor'],
    ['wrong version', b64('2.1.1')],
    ['leading zero', b64('1.01.1')],
    ['negative', b64('1.-1.1')],
    ['xid8 overflow', b64(`1.${2n ** 64n}.1`)],
    ['bigint overflow', b64(`1.1.${2n ** 63n}`)],
    ['extra part', b64('1.1.1.1')],
    ['padded base64', `${b64('1.1.1')}=`],
    ['empty', '']
  ])('rejects %s with INVALID_CURSOR', (_name, value) => {
    try {
      decodeCursor(value);
      expect.unreachable();
    } catch (err) {
      expect(err).toBeInstanceOf(AppError);
      expect((err as AppError).code).toBe(ErrorCode.INVALID_CURSOR);
      expect((err as AppError).statusCode).toBe(400);
    }
  });
});

describe('command hash', () => {
  it('ignores key order and undefined fields, but not values, types or arrays order', () => {
    expect(canonicalJson({ b: 1, a: { d: [2, 1], c: null } })).toBe('{"a":{"c":null,"d":[2,1]},"b":1}');
    expect(canonicalJson({ a: 1, skip: undefined })).toBe('{"a":1}');
    const h = (p: unknown, t = 'shop.updateProfile') => Buffer.from(commandHash(t, p)).toString('hex');
    expect(h({ name: 'A', pincode: '221001' })).toBe(h({ pincode: '221001', name: 'A' }));
    expect(h({ name: 'A' })).not.toBe(h({ name: 'B' }));
    expect(h({ n: 1 })).not.toBe(h({ n: '1' }));
    expect(h({ l: [1, 2] })).not.toBe(h({ l: [2, 1] }));
    expect(h({ name: 'A' })).not.toBe(h({ name: 'A' }, 'other.type'));
    // The separator stops type/payload boundary tricks.
    expect(h({}, 'a')).not.toBe(h({}, 'a\n{}'));
  });
});
