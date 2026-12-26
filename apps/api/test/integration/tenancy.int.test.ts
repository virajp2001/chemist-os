import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type pg from 'pg';
import { newId } from '@chemist/domain';
import { type Db } from '../../src/db/client.js';
import { withShop } from '../../src/db/tenancy.js';
import { enqueueEvent } from '../../src/db/outbox.js';
import { addLicence, appDb, createShop, ownerClient, type TestShop } from './fixtures.js';

let db: Db;
let owner: pg.Client;
let a: TestShop;
let b: TestShop;
let licenceA: string;
let licenceB: string;

beforeAll(async () => {
  db = appDb();
  owner = await ownerClient();
  a = await createShop(db, 'Shop A');
  b = await createShop(db, 'Shop B');
  licenceA = await addLicence(db, a.shopId);
  licenceB = await addLicence(db, b.shopId);
});

afterAll(async () => {
  await db?.$disconnect();
  await owner?.end();
});

describe('database guard rails', () => {
  it('has RLS enabled AND forced on every shop-owned table', async () => {
    const { rows } = await owner.query<{ tbl: string; rls: boolean; forced: boolean }>(`
      SELECT n.nspname || '.' || c.relname AS tbl, c.relrowsecurity AS rls, c.relforcerowsecurity AS forced
      FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE c.relkind = 'r'
        AND n.nspname IN ('identity', 'shop', 'platform', 'sync', 'catalog', 'inventory')
        AND (EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = c.oid AND a.attname = 'shop_id' AND NOT a.attisdropped)
             OR (n.nspname = 'shop' AND c.relname = 'shop'))
      ORDER BY 1`);
    // The outbox carries shop_id but is insert-only for the app role (checked below).
    const tenantTables = rows.filter((r) => r.tbl !== 'platform.outbox');
    expect(tenantTables.length).toBeGreaterThanOrEqual(6);
    for (const t of tenantTables) {
      expect({ table: t.tbl, rls: t.rls, forced: t.forced }).toEqual({ table: t.tbl, rls: true, forced: true });
    }
  });

  it('runs the API as a role that cannot bypass RLS and cannot read the outbox', async () => {
    const { rows } = await owner.query(`
      SELECT rolsuper, rolbypassrls,
             has_table_privilege('chemist_app', 'platform.outbox', 'SELECT') AS outbox_select,
             has_table_privilege('chemist_app', 'platform.audit_log', 'UPDATE') AS audit_update,
             has_table_privilege('chemist_app', 'platform.audit_log', 'DELETE') AS audit_delete
      FROM pg_roles WHERE rolname = 'chemist_app'`);
    expect(rows[0]).toEqual({
      rolsuper: false,
      rolbypassrls: false,
      outbox_select: false,
      audit_update: false,
      audit_delete: false
    });
  });
});

describe('tenant isolation (cross-tenant suite)', () => {
  it('returns nothing from tenant tables without a shop context (fails closed)', async () => {
    expect(await db.shop.findMany()).toEqual([]);
    expect(await db.membership.count()).toBe(0);
    expect(await db.drugLicence.count()).toBe(0);
    expect(await db.auditEntry.count()).toBe(0);
  });

  it("lets a shop see only its own rows, even when asking for another shop's by id", async () => {
    await withShop(db, a.shopId, async (tx) => {
      expect((await tx.shop.findMany()).map((s) => s.id)).toEqual([a.shopId]);
      expect((await tx.drugLicence.findMany()).map((l) => l.id)).toEqual([licenceA]);
      expect(await tx.drugLicence.findUnique({ where: { shopId_id: { shopId: b.shopId, id: licenceB } } })).toBeNull();
      expect(await tx.membership.findMany({ where: { shopId: b.shopId } })).toEqual([]);
    });
  });

  it('rejects writing a row that belongs to another shop', async () => {
    await expect(
      withShop(db, a.shopId, (tx) =>
        tx.drugLicence.create({
          data: {
            shopId: b.shopId,
            id: newId(),
            form: 'FORM_21',
            licenceNo: 'SNEAKY-1',
            issuingState: 'UP',
            validTo: new Date('2030-01-01')
          }
        })
      )
    ).rejects.toThrow(/row-level security/i);
  });

  it("cannot update or delete another shop's rows", async () => {
    const counts = await withShop(db, a.shopId, async (tx) => ({
      updated: (await tx.drugLicence.updateMany({ where: { shopId: b.shopId }, data: { licenceNo: 'HIJACKED' } }))
        .count,
      deleted: (await tx.membership.deleteMany({ where: { shopId: b.shopId } })).count
    }));
    expect(counts).toEqual({ updated: 0, deleted: 0 });
    await withShop(db, b.shopId, async (tx) => {
      expect((await tx.drugLicence.findMany()).every((l) => l.licenceNo !== 'HIJACKED')).toBe(true);
      expect(await tx.membership.count()).toBe(1);
    });
  });

  it('cannot switch row security off', async () => {
    await expect(
      withShop(db, a.shopId, async (tx) => {
        await tx.$executeRawUnsafe('SET LOCAL row_security = off');
        return tx.shop.findMany();
      })
    ).rejects.toThrow(/row-level security/i);
  });

  it('never leaks the tenant context to the next use of a pooled connection', async () => {
    const single = appDb(1);
    try {
      await withShop(single, a.shopId, async (tx) => expect(await tx.shop.count()).toBe(1));
      expect(await single.shop.count()).toBe(0);
      await withShop(single, b.shopId, async (tx) => {
        expect((await tx.shop.findMany()).map((s) => s.id)).toEqual([b.shopId]);
      });
    } finally {
      await single.$disconnect();
    }
  });

  it('allows a licence number to be registered by only one shop on the platform', async () => {
    const shared = `UP-DUP-${newId().slice(-6)}`;
    await addLicence(db, a.shopId, shared);
    await expect(addLicence(db, b.shopId, shared)).rejects.toMatchObject({ code: 'P2002' });
  });

  it('rejects a malformed shop id before touching the database', async () => {
    await expect(withShop(db, "x' OR 1=1 --", async () => 1)).rejects.toThrow(TypeError);
  });
});

describe('PostGIS', () => {
  it('stores a shop pin and measures distance in metres', async () => {
    const metres = await withShop(db, a.shopId, async (tx) => {
      await tx.$executeRaw`
        UPDATE shop.shop SET location = ST_SetSRID(ST_MakePoint(82.9739, 25.3176), 4326)::geography,
                             location_accuracy_m = 12
        WHERE id = ${a.shopId}::uuid`;
      const rows = await tx.$queryRaw<{ d: number }[]>`
        SELECT ST_Distance(location, ST_SetSRID(ST_MakePoint(82.9839, 25.3176), 4326)::geography) AS d
        FROM shop.shop WHERE id = ${a.shopId}::uuid`;
      return Number(rows[0]!.d);
    });
    // 0.01° of longitude at 25.3°N ≈ 1.006 km.
    expect(metres).toBeGreaterThan(990);
    expect(metres).toBeLessThan(1_020);
  });
});

describe('transactional outbox', () => {
  const countEvents = async (topic: string) =>
    Number((await owner.query('SELECT count(*) FROM platform.outbox WHERE topic = $1', [topic])).rows[0].count);

  it('keeps an event only if its transaction commits', async () => {
    const committed = `test.committed.${newId()}`;
    const rolledBack = `test.rolledback.${newId()}`;
    await withShop(db, a.shopId, (tx) => enqueueEvent(tx, { topic: committed, shopId: a.shopId, payload: { n: 1 } }));
    await expect(
      withShop(db, a.shopId, async (tx) => {
        await enqueueEvent(tx, { topic: rolledBack, shopId: a.shopId, payload: { n: 2 } });
        throw new Error('business rule failed');
      })
    ).rejects.toThrow('business rule failed');
    expect(await countEvents(committed)).toBe(1);
    expect(await countEvents(rolledBack)).toBe(0);
  });

  it('does not let the API role read the outbox', async () => {
    await expect(db.$queryRaw`SELECT * FROM platform.outbox`).rejects.toThrow(/permission denied/i);
  });
});
