import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type pg from 'pg';
import { z } from 'zod';
import {
  ErrorCode,
  meResponseSchema,
  shopDetailSchema,
  syncEntitySchema,
  syncPullResponseSchema,
  syncPushResponseSchema,
  type ShopDetail,
  type SyncChange,
  type SyncOp,
  type SyncPullResponse,
  type SyncPushResponse
} from '@chemist/contracts';
import { newId } from '@chemist/domain';
import { withShop } from '../../src/db/tenancy.js';
import { createSyncService } from '../../src/modules/sync/sync.service.js';
import { type CommandHandler } from '../../src/modules/sync/sync.commands.js';
import { encodeCursor } from '../../src/modules/sync/sync.cursor.js';
import { ownerClient } from './fixtures.js';
import { createHarness, type Harness, type User } from './harness.js';

let h: Harness;
let owner: pg.Client;

const hlc = (deviceId: string, ms = Date.now(), counter = 0) => `${ms}-${String(counter).padStart(4, '0')}-${deviceId}`;
const op = (deviceId: string, type: string, payload: Record<string, unknown>, opId = newId()): SyncOp => ({
  opId,
  type,
  hlc: hlc(deviceId),
  payload
});

interface Device {
  user: User;
  deviceId: string;
  shopId: string;
}

async function createShop(user: User, name = 'Sharma Medical Hall'): Promise<ShopDetail> {
  const res = await h.post('/shops', user, {
    name,
    addressLine: 'Main road, Phulpur',
    pincode: '221001',
    stateCode: 'UP',
    districtLgdCode: 170
  });
  expect(res.statusCode, res.body).toBe(201);
  return shopDetailSchema.parse(res.json());
}

/** An owner logged in on a bound device, with a fresh shop. */
async function ownerDevice(): Promise<Device> {
  const deviceId = newId();
  const user = await h.login(undefined, { deviceId });
  const shop = await createShop(user);
  return { user, deviceId, shopId: shop.id };
}

async function push(d: Device, ops: SyncOp[], deviceId = d.deviceId): Promise<SyncPushResponse> {
  const res = await h.post(`/shops/${d.shopId}/sync/push`, d.user, { deviceId, ops });
  expect(res.statusCode, res.body).toBe(200);
  return syncPushResponseSchema.parse(res.json());
}

async function pull(d: Device, cursor?: string, limit?: number): Promise<SyncPullResponse> {
  const qs = new URLSearchParams({ deviceId: d.deviceId });
  if (cursor) qs.set('cursor', cursor);
  if (limit) qs.set('limit', String(limit));
  const res = await h.get(`/shops/${d.shopId}/sync/pull?${qs}`, d.user);
  expect(res.statusCode, res.body).toBe(200);
  return syncPullResponseSchema.parse(res.json());
}

/** Pull until drained; returns every change and the final cursor. */
async function pullAll(d: Device, cursor?: string, limit = 500) {
  const changes: SyncChange[] = [];
  let next = cursor;
  for (let i = 0; i < 100; i++) {
    const page = await pull(d, next, limit);
    changes.push(...page.changes);
    next = page.cursor;
    if (!page.hasMore) return { changes, cursor: next };
  }
  throw new Error('feed did not drain');
}

const auditCount = (shopId: string, action: string) =>
  withShop(h.db, shopId, (tx) => tx.auditEntry.count({ where: { action } }));

beforeAll(async () => {
  h = await createHarness();
  owner = await ownerClient();
});

afterAll(async () => {
  await h?.close();
  await owner?.end();
});

describe('device binding and access', () => {
  it('refuses a session that is not bound to the device in the request', async () => {
    const d = await ownerDevice();
    const other = await h.post(`/shops/${d.shopId}/sync/push`, d.user, {
      deviceId: newId(),
      ops: [op(d.deviceId, 'shop.updateProfile', { name: 'X Medical' })]
    });
    expect(other.statusCode).toBe(403);
    expect(other.json().code).toBe(ErrorCode.DEVICE_MISMATCH);

    // A session with no device (e.g. a web login) cannot sync.
    await owner.query(`UPDATE identity.session SET device_id = NULL WHERE person_id = $1`, [d.user.personId]);
    const res = await h.get(`/shops/${d.shopId}/sync/pull?deviceId=${d.deviceId}`, d.user);
    expect(res.statusCode).toBe(403);
    expect(res.json().code).toBe(ErrorCode.DEVICE_MISMATCH);
  });

  it('requires a token, a membership of the shop, and a valid body', async () => {
    const d = await ownerDevice();
    expect((await h.get(`/shops/${d.shopId}/sync/pull?deviceId=${d.deviceId}`)).statusCode).toBe(401);

    const stranger = await ownerDevice();
    const res = await h.get(`/shops/${d.shopId}/sync/pull?deviceId=${stranger.deviceId}`, stranger.user);
    expect(res.statusCode).toBe(403);

    const tooMany = Array.from({ length: 101 }, () => op(d.deviceId, 'shop.updateProfile', { name: 'A' }));
    const big = await h.post(`/shops/${d.shopId}/sync/push`, d.user, { deviceId: d.deviceId, ops: tooMany });
    expect(big.statusCode).toBe(400);
    const badHlc = await h.post(`/shops/${d.shopId}/sync/push`, d.user, {
      deviceId: d.deviceId,
      ops: [{ ...op(d.deviceId, 'shop.updateProfile', {}), hlc: 'yesterday' }]
    });
    expect(badHlc.statusCode).toBe(400);
    const badLimit = await h.get(`/shops/${d.shopId}/sync/pull?deviceId=${d.deviceId}&limit=0`, d.user);
    expect(badLimit.statusCode).toBe(400);
  });

  it('stops a revoked device', async () => {
    const d = await ownerDevice();
    await pull(d); // registers the device
    await owner.query(`UPDATE sync.device SET revoked_at = now() WHERE shop_id = $1 AND id = $2`, [
      d.shopId,
      d.deviceId
    ]);
    const res = await h.get(`/shops/${d.shopId}/sync/pull?deviceId=${d.deviceId}`, d.user);
    expect(res.statusCode).toBe(403);
    expect(res.json().code).toBe(ErrorCode.DEVICE_MISMATCH);
  });
});

describe('push', () => {
  it('applies a command once, audits it once, and replays the stored result on a re-push', async () => {
    const d = await ownerDevice();
    const o = op(d.deviceId, 'shop.updateProfile', { name: 'Sharma Medicos' });
    const first = await push(d, [o]);
    expect(first.results).toEqual([{ opId: o.opId, status: 'APPLIED', result: { shopId: d.shopId } }]);

    // The response was "lost": the device pushes the same op again.
    const again = await push(d, [o]);
    expect(again.results[0]).toMatchObject({ status: 'DUPLICATE', originalStatus: 'APPLIED' });

    const shop = shopDetailSchema.parse((await h.get(`/shops/${d.shopId}`, d.user)).json());
    expect(shop.name).toBe('Sharma Medicos');
    expect(await auditCount(d.shopId, 'shop.updated')).toBe(1);
  });

  it('applies concurrent pushes of the same op exactly once (chaos: duplicate push)', async () => {
    const d = await ownerDevice();
    const o = op(d.deviceId, 'shop.updateProfile', { name: 'Race Medical' });
    const all = await Promise.all(Array.from({ length: 8 }, () => push(d, [o])));
    const statuses = all.map((r) => r.results[0]!.status).sort();
    expect(statuses.filter((s) => s === 'APPLIED')).toHaveLength(1);
    expect(statuses.filter((s) => s === 'DUPLICATE')).toHaveLength(7);
    expect(await auditCount(d.shopId, 'shop.updated')).toBe(1);
    const { rows } = await owner.query(`SELECT count(*)::int AS n FROM sync.op_log WHERE op_id = $1`, [o.opId]);
    expect(rows[0].n).toBe(1);
  });

  it('refuses an opId reused for a different command', async () => {
    const d = await ownerDevice();
    const o = op(d.deviceId, 'shop.updateProfile', { name: 'First Name Medical' });
    await push(d, [o]);
    const reused = await push(d, [{ ...o, payload: { name: 'Second Name Medical' } }]);
    expect(reused.results[0]).toMatchObject({ status: 'REJECTED', code: ErrorCode.OP_ID_REUSED });
    // Same command with keys in another order is the same command.
    const reordered = await push(d, [{ ...o, payload: JSON.parse('{"name":"First Name Medical"}') }]);
    expect(reordered.results[0]!.status).toBe('DUPLICATE');
  });

  it('records a business-rule rejection with no partial effects, and replays it', async () => {
    const d = await ownerDevice();
    // District 990001 is in Bihar, not UP: the handler refuses after starting its transaction.
    const o = op(d.deviceId, 'shop.updateProfile', { name: 'Should Not Stick', districtLgdCode: 990001 });
    const res = await push(d, [o]);
    expect(res.results[0]).toMatchObject({ status: 'REJECTED', code: ErrorCode.VALIDATION_FAILED });
    const shop = shopDetailSchema.parse((await h.get(`/shops/${d.shopId}`, d.user)).json());
    expect(shop.name).toBe('Sharma Medical Hall');
    expect(await auditCount(d.shopId, 'shop.updated')).toBe(0);

    const again = await push(d, [o]);
    expect(again.results[0]).toMatchObject({
      status: 'DUPLICATE',
      originalStatus: 'REJECTED',
      code: ErrorCode.VALIDATION_FAILED
    });
  });

  it('rejects unknown types, bad payloads, oversized payloads and missing permission per op, not per batch', async () => {
    const d = await ownerDevice();
    const staffDevice = newId();
    const staffPhone = h.newPhone();
    expect((await h.post(`/shops/${d.shopId}/staff`, d.user, { phone: staffPhone, role: 'STAFF' })).statusCode).toBe(
      201
    );
    const staff: Device = {
      user: await h.login(staffPhone, { deviceId: staffDevice }),
      deviceId: staffDevice,
      shopId: d.shopId
    };

    const results = (
      await push(d, [
        op(d.deviceId, 'bill.create', { lines: [] }),
        op(d.deviceId, 'shop.updateProfile', { pincode: 12 }),
        op(d.deviceId, 'shop.updateProfile', { name: 'x'.repeat(20_000) }),
        op(d.deviceId, 'shop.updateProfile', { name: 'Nul\u0000Medical' }),
        op(d.deviceId, 'shop.updateProfile', { name: 'Bell\u0007Medical' }),
        op(d.deviceId, 'shop.updateProfile', { name: 'Still Applied Medical' })
      ])
    ).results;
    expect(results.map((r) => [r.status, r.code])).toEqual([
      ['REJECTED', ErrorCode.UNKNOWN_COMMAND],
      ['REJECTED', ErrorCode.VALIDATION_FAILED],
      ['REJECTED', ErrorCode.VALIDATION_FAILED],
      ['REJECTED', ErrorCode.VALIDATION_FAILED],
      ['REJECTED', ErrorCode.VALIDATION_FAILED],
      ['APPLIED', undefined]
    ]);

    const denied = await push(staff, [op(staffDevice, 'shop.updateProfile', { name: 'Staff Rename' })]);
    expect(denied.results[0]).toMatchObject({ status: 'REJECTED', code: ErrorCode.FORBIDDEN });
  });

  it('survives hostile payloads without a 500 or a jammed queue (chaos: poison op)', async () => {
    const d = await ownerDevice();
    // Deeper than JSON.stringify can even produce, so the body is written as text.
    const DEEP = '__DEEP__';
    const wide = Object.fromEntries(Array.from({ length: 6_000 }, (_, i) => [`k${i}`, 1]));
    const body = {
      deviceId: d.deviceId,
      ops: [
        op(d.deviceId, 'shop.updateProfile', { a: DEEP }),
        op(d.deviceId, 'shop.updateProfile', wide),
        op(d.deviceId, 'shop.updateProfile', { ['k\u0000']: 1 }),
        op(d.deviceId, 'shop.updateProfile', { name: 'After Poison Medical' })
      ]
    };
    const raw = JSON.stringify(body).replace(`"${DEEP}"`, `${'['.repeat(100_000)}1${']'.repeat(100_000)}`);
    const send = () =>
      h.app.inject({
        method: 'POST',
        url: `/shops/${d.shopId}/sync/push`,
        payload: raw,
        headers: { authorization: `Bearer ${d.user.accessToken}`, 'content-type': 'application/json' }
      });
    const res = await send();
    expect(res.statusCode, res.body).toBe(200);
    const results = syncPushResponseSchema.parse(res.json()).results;
    expect(results.map((r) => r.status)).toEqual(['REJECTED', 'REJECTED', 'REJECTED', 'APPLIED']);
    expect(results.slice(0, 3).map((r) => r.message)).toEqual([
      'payload: nested too deeply',
      'payload: too many values',
      'payload: field names must not contain NUL characters'
    ]);
    // Same answer on a re-push (deterministic, so nothing needed recording).
    const again = syncPushResponseSchema.parse((await send()).json());
    expect(again.results.map((r) => r.status)).toEqual(['REJECTED', 'REJECTED', 'REJECTED', 'DUPLICATE']);

    // Malformed envelopes are refused as a whole (the app validates ops before queueing them).
    for (const bad of [
      { deviceId: d.deviceId, ops: [{ ...op(d.deviceId, 'x', {}), type: 'shop.update\u0000Profile' }] },
      { deviceId: d.deviceId, ops: [op(d.deviceId, 'constructor', {})] },
      { deviceId: d.deviceId, appVersion: 'v1\u0000', ops: [op(d.deviceId, 'shop.updateProfile', {})] }
    ]) {
      const r = await h.post(`/shops/${d.shopId}/sync/push`, d.user, bad);
      expect(r.statusCode, r.body).toBe(400);
    }
    // The REST route shares the contract: control characters are a 400, not a database 500.
    const rest = await h.patch(`/shops/${d.shopId}`, d.user, { name: 'Rest\u0000Medical' });
    expect(rest.statusCode).toBe(400);
  });

  it('only replays an outcome to the device that sent it, and never a result to a member without the permission', async () => {
    const d = await ownerDevice();
    const o = op(d.deviceId, 'shop.updateProfile', { name: 'Replay Medical' });
    expect((await push(d, [o])).results[0]!.status).toBe('APPLIED');

    const staffDevice = newId();
    const staffPhone = h.newPhone();
    await h.post(`/shops/${d.shopId}/staff`, d.user, { phone: staffPhone, role: 'STAFF' });
    const staff: Device = {
      user: await h.login(staffPhone, { deviceId: staffDevice }),
      deviceId: staffDevice,
      shopId: d.shopId
    };
    const stolen = await push(staff, [o]);
    expect(stolen.results[0]).toMatchObject({ status: 'REJECTED', code: ErrorCode.OP_ID_REUSED });
    expect(stolen.results[0]!.result).toBeUndefined();
  });

  it('flags an op stamped far in the future (device clock ahead) but still applies it', async () => {
    const d = await ownerDevice();
    const o = {
      ...op(d.deviceId, 'shop.updateProfile', { name: 'Future Medical' }),
      hlc: hlc(d.deviceId, Date.now() + 86_400_000)
    };
    const res = await push(d, [o]);
    expect(res.results[0]).toMatchObject({ status: 'APPLIED', flags: ['CLOCK_SKEW'] });
    expect((await push(d, [o])).results[0]).toMatchObject({ status: 'DUPLICATE', flags: ['CLOCK_SKEW'] });
  });

  it('marks later ops RETRY after a temporary failure, so order is kept and nothing is recorded', async () => {
    const d = await ownerDevice();
    const access = { shopId: d.shopId, membershipId: '', role: 'OWNER' as const, isPharmacist: false };
    const me = meResponseSchema.parse((await h.get('/me', d.user)).json());
    access.membershipId = me.memberships.find((m) => m.shopId === d.shopId)!.membershipId;
    const sessionId = JSON.parse(Buffer.from(d.user.accessToken.split('.')[1]!, 'base64url').toString()).sid as string;
    const failing: CommandHandler = {
      permission: 'shop.view',
      schema: z.object({}),
      apply: () => Promise.reject(new Error('database went away'))
    };
    const errors: unknown[] = [];
    const service = createSyncService({
      db: h.db,
      commands: { 'shop.updateProfile': failing } as never, // only this command is exercised
      log: { error: (o: unknown) => errors.push(o) } as never
    });
    const ops = [op(d.deviceId, 'shop.updateProfile', {}), op(d.deviceId, 'shop.updateProfile', {})];
    const res = await service.push({ personId: d.user.personId, sessionId }, access, { deviceId: d.deviceId, ops });
    expect(res.results.map((r) => r.status)).toEqual(['RETRY', 'RETRY']);
    expect(errors).toHaveLength(1);
    const { rows } = await owner.query(`SELECT count(*)::int AS n FROM sync.op_log WHERE shop_id = $1`, [d.shopId]);
    expect(rows[0].n).toBe(0);
  });
});

describe('database errors', () => {
  async function serviceWith(handler: CommandHandler) {
    const d = await ownerDevice();
    const me = meResponseSchema.parse((await h.get('/me', d.user)).json());
    const access = {
      shopId: d.shopId,
      membershipId: me.memberships.find((m) => m.shopId === d.shopId)!.membershipId,
      role: 'OWNER' as const,
      isPharmacist: false
    };
    const sessionId = JSON.parse(Buffer.from(d.user.accessToken.split('.')[1]!, 'base64url').toString()).sid as string;
    const logs: unknown[] = [];
    const service = createSyncService({
      db: h.db,
      commands: { 'shop.updateProfile': handler } as never, // only this command is exercised
      log: { error: (o: unknown) => logs.push(o), warn: (o: unknown) => logs.push(o) } as never
    });
    const run = (ops: SyncOp[]) =>
      service.push({ personId: d.user.personId, sessionId }, access, { deviceId: d.deviceId, ops });
    return { d, run, logs };
  }

  it('rejects (and records) an op the database refuses as bad data, instead of retrying it forever', async () => {
    // Division by zero (22012) and a NUL byte in a bound text parameter (22021).
    for (const [sql, params] of [
      ['SELECT 1 / 0', []],
      ['SELECT $1::text', ['a\u0000b']]
    ] as const) {
      const { d, run } = await serviceWith({
        permission: 'shop.view',
        schema: z.object({}),
        apply: async (tx) => {
          await tx.$executeRawUnsafe(sql, ...params);
          return {};
        }
      });
      const first = op(d.deviceId, 'shop.updateProfile', {});
      const second = op(d.deviceId, 'shop.updateProfile', {});
      const res = await run([first, second]);
      expect(
        res.results.map((r) => [r.status, r.code]),
        sql
      ).toEqual([
        ['REJECTED', ErrorCode.VALIDATION_FAILED],
        ['REJECTED', ErrorCode.VALIDATION_FAILED]
      ]);
      expect(res.results[0]!.message).toBe('The data could not be saved');
      expect((await run([first])).results[0]).toMatchObject({ status: 'DUPLICATE', originalStatus: 'REJECTED' });
    }
  });
});

describe('pull', () => {
  it('starts with the shop, its owner membership and later changes, without secrets', async () => {
    const d = await ownerDevice();
    await h.put(`/shops/${d.shopId}/location`, d.user, { lat: 25.3176, lng: 82.9739, accuracyM: 12 });
    expect((await h.put(`/shops/${d.shopId}/me/pin`, d.user, { pin: '4826' })).statusCode).toBe(204);
    const { rows } = await owner.query(`SELECT pin_hash FROM identity.shop_membership WHERE shop_id = $1`, [d.shopId]);
    expect(rows[0].pin_hash).toMatch(/^scrypt\$/);
    const { changes } = await pullAll(d);
    const entities = changes.map((c) => c.entity);
    expect(entities).toContain('shop');
    expect(entities).toContain('membership');
    const text = JSON.stringify(changes);
    for (const secret of ['pin_hash', 'h3_r8', '"location"', 'verified_by']) expect(text).not.toContain(secret);
    expect(changes.find((c) => c.entity === 'shop')!.data).toMatchObject({ id: d.shopId, name: 'Sharma Medical Hall' });
  });

  it('pages with an opaque cursor and never repeats or skips a change', async () => {
    const d = await ownerDevice();
    for (let i = 1; i <= 5; i++) await push(d, [op(d.deviceId, 'shop.updateProfile', { name: `Page Medical ${i}` })]);
    const full = await pullAll(d);
    const paged = await pullAll(d, undefined, 2);
    expect(paged.changes.map((c) => c.version)).toEqual(full.changes.map((c) => c.version));
    expect(new Set(full.changes.map((c) => c.version)).size).toBe(full.changes.length);

    const resumed = await pull(d, full.cursor);
    expect(resumed.changes).toEqual([]);
    expect(resumed.cursor).toBe(full.cursor);
    expect(resumed.hasMore).toBe(false);

    // Versions grow with every write to the same row.
    const shopVersions = full.changes.filter((c) => c.entity === 'shop').map((c) => BigInt(c.version));
    expect(shopVersions.length).toBeGreaterThanOrEqual(6);
    expect([...shopVersions].sort((a, b) => (a < b ? -1 : 1))).toEqual(shopVersions);
  });

  it('rejects malformed, non-canonical and future cursors', async () => {
    const d = await ownerDevice();
    // A cursor beyond this database's transaction counter (e.g. after a restore elsewhere): start over.
    const future = encodeCursor({ txid: 2n ** 62n, id: 1n });
    const res = await h.get(`/shops/${d.shopId}/sync/pull?deviceId=${d.deviceId}&cursor=${future}`, d.user);
    expect(res.statusCode).toBe(400);
    expect(res.json().code).toBe(ErrorCode.INVALID_CURSOR);
    const bad = [
      'not-a-cursor',
      Buffer.from('1.01.2').toString('base64url'),
      Buffer.from('2.1.2').toString('base64url')
    ];
    for (const cursor of bad) {
      const res = await h.get(`/shops/${d.shopId}/sync/pull?deviceId=${d.deviceId}&cursor=${cursor}`, d.user);
      expect(res.statusCode, cursor).toBe(400);
      expect(res.json().code).toBe(ErrorCode.INVALID_CURSOR);
    }
    expect((await pull(d, encodeCursor({ txid: 0n, id: 0n }))).changes.length).toBeGreaterThan(0);
  });

  it("never shows one shop's changes to another shop", async () => {
    const a = await ownerDevice();
    const b = await ownerDevice();
    await push(a, [op(a.deviceId, 'shop.updateProfile', { name: 'Only In A Medical' })]);
    const { changes } = await pullAll(b);
    expect(JSON.stringify(changes)).not.toContain(a.shopId);
    expect(JSON.stringify(changes)).not.toContain('Only In A Medical');
  });

  it('isolates the sync tables by row-level security, not only by the query filter', async () => {
    const a = await ownerDevice();
    const b = await ownerDevice();
    await push(a, [op(a.deviceId, 'shop.updateProfile', { name: 'Rls Medical' })]);
    await pull(a);
    await withShop(h.db, b.shopId, async (tx) => {
      // No WHERE on shop_id: only RLS stands between shop B and shop A rows.
      const feed = await tx.$queryRaw<{ shop_id: string }[]>`SELECT shop_id::text FROM sync.change_log`;
      const ops = await tx.$queryRaw<{ shop_id: string }[]>`SELECT shop_id::text FROM sync.op_log`;
      const devices = await tx.$queryRaw<{ shop_id: string }[]>`SELECT shop_id::text FROM sync.device`;
      for (const rows of [feed, ops, devices]) expect(rows.every((r) => r.shop_id === b.shopId)).toBe(true);
      expect(feed.length).toBeGreaterThan(0);
    });
    await expect(
      withShop(
        h.db,
        b.shopId,
        (tx) =>
          tx.$executeRaw`INSERT INTO sync.change_log (shop_id, entity, entity_id, op, data)
          VALUES (${a.shopId}::uuid, 'shop', ${a.shopId}::uuid, 'UPSERT', '{}')`
      )
    ).rejects.toThrow(/row-level security/);
    await expect(
      withShop(h.db, a.shopId, (tx) => tx.$executeRaw`UPDATE sync.op_log SET message = 'x'`)
    ).rejects.toThrow(/permission denied/);
    await expect(withShop(h.db, a.shopId, (tx) => tx.$executeRaw`DELETE FROM sync.change_log`)).rejects.toThrow(
      /permission denied/
    );
    // The app cannot choose a feed position or un-revoke a device.
    await expect(
      withShop(
        h.db,
        a.shopId,
        (tx) =>
          tx.$executeRaw`INSERT INTO sync.change_log (shop_id, txid, entity, entity_id, op)
          VALUES (${a.shopId}::uuid, '1'::xid8, 'shop', ${a.shopId}::uuid, 'UPSERT')`
      )
    ).rejects.toThrow(/permission denied/);
    await expect(
      withShop(h.db, a.shopId, (tx) => tx.$executeRaw`UPDATE sync.device SET revoked_at = NULL`)
    ).rejects.toThrow(/permission denied/);
  });

  it('only emits entities this contract version knows (clients accept unknown names, the server never sends one)', async () => {
    // Every change-capture trigger names its entity; each must be in syncEntitySchema, and each schema entity
    // must have a trigger. Adding a captured table without extending the contract fails here.
    const { rows } = await owner.query<{ def: string }>(`
      SELECT pg_get_triggerdef(t.oid) AS def FROM pg_trigger t
      JOIN pg_proc p ON p.oid = t.tgfoid JOIN pg_namespace n ON n.oid = p.pronamespace
      WHERE n.nspname = 'sync' AND p.proname = 'capture_change' AND NOT t.tgisinternal`);
    const captured = rows.map((r) => /capture_change\('[^']*', '([^']*)'/.exec(r.def)?.[1]);
    expect([...new Set(captured)].sort()).toEqual([...syncEntitySchema.options].sort());
    // And what a pull actually returns parses with the closed list.
    const d = await ownerDevice();
    await push(d, [op(d.deviceId, 'shop.updateProfile', { name: 'Known Entity Medical' })]);
    const { changes } = await pullAll(d);
    expect(changes.length).toBeGreaterThan(0);
    for (const c of changes) expect(syncEntitySchema.safeParse(c.entity).success, c.entity).toBe(true);
    const { rows: logged } = await owner.query<{ entity: string }>(`SELECT DISTINCT entity FROM sync.change_log`);
    for (const { entity } of logged) expect(syncEntitySchema.options, entity).toContain(entity);
  });

  it('sends only allow-listed columns, and fails here when a captured table gains a column', async () => {
    const { rows } = await owner.query<{ t: string; cols: string }>(`
      SELECT table_schema || '.' || table_name AS t, string_agg(column_name, ',' ORDER BY column_name) AS cols
      FROM information_schema.columns
      WHERE (table_schema, table_name) IN (('shop','shop'),('identity','shop_membership'),('shop','pharmacist'),('shop','drug_licence'))
      GROUP BY 1 ORDER BY 1`);
    // Review the sync_capture trigger arguments (what devices see) whenever this list changes.
    expect(Object.fromEntries(rows.map((r) => [r.t, r.cols]))).toEqual({
      'identity.shop_membership': 'active,created_at,id,person_id,pin_hash,role,shop_id,updated_at',
      'shop.drug_licence':
        'created_at,form,id,issuing_state,licence_no,shop_id,updated_at,valid_from,valid_to,verification_status,verified_at,verified_by,verified_via',
      'shop.pharmacist':
        'active,council_state,created_at,full_name,id,membership_id,registration_no,shop_id,updated_at,verification_status,verified_at',
      'shop.shop':
        'address_line,created_at,district_lgd_code,gst_status,gstin,h3_r8,id,location,location_accuracy_m,name,pincode,state_code,status,tier,timezone,updated_at,verified_at'
    });
  });

  it('holds back changes behind a still-running transaction, then delivers both without skipping (chaos)', async () => {
    const d = await ownerDevice();
    const start = await pullAll(d);

    // A long transaction takes an older transaction id and writes a feed row, but does not commit yet.
    await owner.query('BEGIN');
    try {
      await owner.query(
        `INSERT INTO sync.change_log (shop_id, entity, entity_id, op, data) VALUES ($1, 'shop', $1, 'UPSERT', '{"marker":"slow"}')`,
        [d.shopId]
      );
      // A newer transaction commits a change through the API.
      await push(d, [op(d.deviceId, 'shop.updateProfile', { name: 'Fast Medical' })]);

      const during = await pull(d, start.cursor);
      expect(during.changes).toEqual([]); // the newer change waits: delivering it now would let the cursor pass the slow row
      expect(during.cursor).toBe(start.cursor);
      await owner.query('COMMIT');
    } catch (err) {
      await owner.query('ROLLBACK');
      throw err;
    }

    const after = await pullAll(d, start.cursor);
    expect(after.changes.map((c) => (c.data as { marker?: string; name?: string }).marker ?? c.data?.name)).toEqual([
      'slow',
      'Fast Medical'
    ]);
  });

  it('gives a later write to the same row a higher version even when its transaction id is older', async () => {
    const d = await ownerDevice();
    const start = await pullAll(d);
    await owner.query('BEGIN');
    try {
      await owner.query('SELECT pg_current_xact_id()'); // take the older transaction id now
      await push(d, [op(d.deviceId, 'shop.updateProfile', { name: 'Written First Medical' })]);
      await owner.query(`UPDATE shop.shop SET name = 'Written Last Medical' WHERE id = $1`, [d.shopId]);
      await owner.query('COMMIT');
    } catch (err) {
      await owner.query('ROLLBACK');
      throw err;
    }
    const { changes } = await pullAll(d, start.cursor);
    const shopChanges = changes.filter((c) => c.entity === 'shop');
    // Feed order follows transaction ids (older first), but the version says which write is newest.
    expect(shopChanges.map((c) => c.data?.name)).toEqual(['Written Last Medical', 'Written First Medical']);
    const newest = shopChanges.reduce((x, y) => (BigInt(y.version) > BigInt(x.version) ? y : x));
    expect(newest.data?.name).toBe('Written Last Medical');
  });
});
