import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type pg from 'pg';
import { type Db } from '../../src/db/client.js';
import { withShop } from '../../src/db/tenancy.js';
import { appendAudit, verifyAuditChain } from '../../src/db/audit.js';
import { appDb, createShop, ownerClient } from './fixtures.js';

let db: Db;
let owner: pg.Client;

beforeAll(async () => {
  db = appDb();
  owner = await ownerClient();
});

afterAll(async () => {
  await db?.$disconnect();
  await owner?.end();
});

const record = (shopId: string, action: string, data: Record<string, string | number> = {}) =>
  withShop(db, shopId, (tx) => appendAudit(tx, shopId, { action, entityType: 'shop', entityId: shopId, data }));

const verify = (shopId: string) => withShop(db, shopId, (tx) => verifyAuditChain(tx, shopId));

/** Superuser-only tamper simulation: briefly lift the append-only trigger. */
async function tamper(sql: string, params: unknown[]) {
  await owner.query('ALTER TABLE platform.audit_log DISABLE TRIGGER audit_log_append_only');
  try {
    await owner.query(sql, params);
  } finally {
    await owner.query('ALTER TABLE platform.audit_log ENABLE TRIGGER audit_log_append_only');
  }
}

describe('hash-chained audit log', () => {
  it('appends entries with consecutive sequence numbers and a valid chain', async () => {
    const { shopId } = await createShop(db);
    const seqs = [];
    for (const action of ['shop.created', 'licence.added', 'staff.added']) {
      seqs.push((await record(shopId, action, { step: action })).seq);
    }
    expect(seqs).toEqual([1n, 2n, 3n]);
    expect(await verify(shopId)).toEqual({ valid: true, entries: 3 });
  });

  it('stays gap-free and valid under concurrent writes for the same shop', async () => {
    const { shopId } = await createShop(db);
    await Promise.all(Array.from({ length: 20 }, (_, i) => record(shopId, 'bill.created', { i })));
    const seqs = await withShop(db, shopId, async (tx) =>
      (await tx.auditEntry.findMany({ orderBy: { seq: 'asc' }, select: { seq: true } })).map((e) => Number(e.seq))
    );
    expect(seqs).toEqual(Array.from({ length: 20 }, (_, i) => i + 1));
    expect(await verify(shopId)).toEqual({ valid: true, entries: 20 });
  });

  it('cannot be updated or deleted by the API role', async () => {
    const { shopId } = await createShop(db);
    await record(shopId, 'shop.created');
    await expect(
      withShop(db, shopId, (tx) => tx.$executeRaw`UPDATE platform.audit_log SET action = 'forged'`)
    ).rejects.toThrow(/permission denied/i);
    await expect(withShop(db, shopId, (tx) => tx.$executeRaw`DELETE FROM platform.audit_log`)).rejects.toThrow(
      /permission denied/i
    );
  });

  it('blocks UPDATE, DELETE and TRUNCATE even for the database owner', async () => {
    const { shopId } = await createShop(db);
    await record(shopId, 'shop.created');
    await expect(
      owner.query(`UPDATE platform.audit_log SET action = 'x' WHERE shop_id = $1`, [shopId])
    ).rejects.toThrow(/append-only/);
    await expect(owner.query(`DELETE FROM platform.audit_log WHERE shop_id = $1`, [shopId])).rejects.toThrow(
      /append-only/
    );
    await expect(owner.query('TRUNCATE platform.audit_log')).rejects.toThrow(/append-only/);
  });

  it('detects an edited entry and names where the chain breaks', async () => {
    const { shopId } = await createShop(db);
    for (let i = 1; i <= 4; i++) await record(shopId, 'price.changed', { mrp: i * 100 });
    await tamper(`UPDATE platform.audit_log SET data = '{"mrp": 1}' WHERE shop_id = $1 AND seq = 2`, [shopId]);
    expect(await verify(shopId)).toMatchObject({
      valid: false,
      brokenAtSeq: 2n,
      reason: 'content does not match hash'
    });
  });

  it('detects a deleted latest entry through the chain head', async () => {
    const { shopId } = await createShop(db);
    for (let i = 1; i <= 3; i++) await record(shopId, 'stock.adjusted', { i });
    await tamper(`DELETE FROM platform.audit_log WHERE shop_id = $1 AND seq = 3`, [shopId]);
    expect(await verify(shopId)).toMatchObject({ valid: false, reason: 'chain head does not match the last entry' });
  });

  it("does not show one shop's audit trail to another", async () => {
    const x = await createShop(db);
    const y = await createShop(db);
    await record(x.shopId, 'shop.created');
    const seen = await withShop(db, y.shopId, (tx) => tx.auditEntry.findMany({ where: { shopId: x.shopId } }));
    expect(seen).toEqual([]);
  });
});
