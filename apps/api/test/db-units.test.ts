import { describe, expect, it, vi } from 'vitest';
import { canonicalJson, computeAuditHash, GENESIS_HASH } from '../src/db/audit.js';
import { withShop } from '../src/db/tenancy.js';
import type { Db } from '../src/db/client.js';

const entry = {
  shopId: '0190f5a0-0000-7000-8000-000000000001',
  seq: 1n,
  occurredAt: new Date('2026-12-24T10:00:00.000Z'),
  actorPersonId: null,
  action: 'shop.created',
  entityType: 'shop',
  entityId: '0190f5a0-0000-7000-8000-000000000001',
  data: { name: 'Shop A', tier: 'VILLAGE' }
};

describe('canonicalJson', () => {
  it('is independent of key order, at every depth', () => {
    expect(canonicalJson({ b: 1, a: { d: 2, c: [3, { f: 4, e: 5 }] } })).toBe(
      canonicalJson({ a: { c: [3, { e: 5, f: 4 }], d: 2 }, b: 1 })
    );
  });

  it('drops undefined values and writes dates as ISO strings', () => {
    expect(canonicalJson({ a: undefined, d: new Date('2026-01-02T03:04:05.006Z') })).toBe(
      '{"d":"2026-01-02T03:04:05.006Z"}'
    );
  });
});

describe('computeAuditHash', () => {
  it('is deterministic and 32 bytes long', () => {
    const h1 = computeAuditHash(GENESIS_HASH, entry);
    expect(h1).toHaveLength(32);
    expect(computeAuditHash(GENESIS_HASH, { ...entry, data: { tier: 'VILLAGE', name: 'Shop A' } })).toEqual(h1);
  });

  it('changes when any field or the previous hash changes', () => {
    const base = computeAuditHash(GENESIS_HASH, entry).toString('hex');
    const variants = [
      computeAuditHash(Buffer.alloc(32, 1), entry),
      computeAuditHash(GENESIS_HASH, { ...entry, seq: 2n }),
      computeAuditHash(GENESIS_HASH, { ...entry, action: 'shop.updated' }),
      computeAuditHash(GENESIS_HASH, { ...entry, data: { name: 'Shop B', tier: 'VILLAGE' } }),
      computeAuditHash(GENESIS_HASH, { ...entry, occurredAt: new Date('2026-12-24T10:00:00.001Z') })
    ].map((h) => h.toString('hex'));
    expect(new Set([base, ...variants]).size).toBe(variants.length + 1);
  });
});

describe('withShop', () => {
  it('refuses a shop id that is not a UUID, without opening a transaction', async () => {
    const $transaction = vi.fn();
    const db = { $transaction } as unknown as Db;
    await expect(withShop(db, "1' OR '1'='1", async () => 1)).rejects.toThrow(TypeError);
    await expect(withShop(db, '', async () => 1)).rejects.toThrow(TypeError);
    expect($transaction).not.toHaveBeenCalled();
  });
});
