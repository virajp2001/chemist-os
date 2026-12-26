import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type pg from 'pg';
import {
  curationItemSchema,
  ErrorCode,
  meResponseSchema,
  offlineCatalogPageSchema,
  shopDetailSchema,
  shopSkuFeedRowSchema,
  syncPullResponseSchema,
  syncPushResponseSchema,
  type CurationItem,
  type OfflineCatalogPage,
  type SyncChange,
  type SyncOp,
  type SyncOpResult
} from '@chemist/contracts';
import { businessDate, newId } from '@chemist/domain';
import { withOpsInShop, withShop } from '../../src/db/tenancy.js';
import { CATALOG_RULES, createCatalogService } from '../../src/modules/catalog/catalog.service.js';
import { LOCAL_ITEM_LIMITS } from '../../src/modules/inventory/inventory.service.js';
import { membershipCacheKey } from '../../src/modules/identity/auth.guard.js';
import { ownerClient } from './fixtures.js';
import { createHarness, type Harness, json, type User } from './harness.js';

let h: Harness;
let owner: pg.Client;
const tag = newId().slice(-6).toUpperCase();
const code = (name: string) => `I${tag}-${name}`;
const today = businessDate(new Date());

// ── Fixtures ──────────────────────────────────────────────────────────────

interface Device {
  user: User;
  deviceId: string;
  shopId: string;
}

const hlc = (deviceId: string) => `${Date.now()}-0000-${deviceId}`;
const op = (d: Device, type: string, payload: Record<string, unknown>, opId = newId()): SyncOp => ({
  opId,
  type,
  hlc: hlc(d.deviceId),
  payload
});

async function ownerDevice(): Promise<Device> {
  const deviceId = newId();
  const user = await h.login(undefined, { deviceId });
  const res = await h.post('/shops', user, {
    name: 'Gupta Medical Store',
    addressLine: 'Station road',
    pincode: '221001',
    stateCode: 'UP',
    districtLgdCode: 170
  });
  expect(res.statusCode, res.body).toBe(201);
  return { user, deviceId, shopId: shopDetailSchema.parse(res.json()).id };
}

/** Another member of the shop, logged in on their own device. */
async function memberDevice(shop: Device, role: 'STAFF' | 'PHARMACIST' | 'AGENT_TEMP'): Promise<Device> {
  const phone = h.newPhone();
  const added = await h.post(`/shops/${shop.shopId}/staff`, shop.user, {
    phone,
    role: role === 'AGENT_TEMP' ? 'STAFF' : role
  });
  expect(added.statusCode, added.body).toBe(201);
  const deviceId = newId();
  const user = await h.login(phone, { deviceId });
  if (role === 'AGENT_TEMP') {
    // The API never hands out AGENT_TEMP to existing members; set it as the schema owner and drop the cached role.
    await owner.query(`UPDATE identity.shop_membership SET role = 'AGENT_TEMP' WHERE shop_id = $1 AND person_id = $2`, [
      shop.shopId,
      user.personId
    ]);
    await h.redis.del(membershipCacheKey(shop.shopId, user.personId));
  }
  return { user, deviceId, shopId: shop.shopId };
}

async function push(d: Device, ops: SyncOp[]): Promise<SyncOpResult[]> {
  const res = await h.post(`/shops/${d.shopId}/sync/push`, d.user, { deviceId: d.deviceId, ops });
  expect(res.statusCode, res.body).toBe(200);
  return syncPushResponseSchema.parse(res.json()).results;
}

async function pushOne(d: Device, type: string, payload: Record<string, unknown>): Promise<SyncOpResult> {
  return (await push(d, [op(d, type, payload)]))[0]!;
}

async function pullAll(d: Device): Promise<SyncChange[]> {
  const changes: SyncChange[] = [];
  let cursor: string | undefined;
  for (let i = 0; i < 50; i++) {
    const qs = new URLSearchParams({ deviceId: d.deviceId, limit: '500' });
    if (cursor) qs.set('cursor', cursor);
    const res = await h.get(`/shops/${d.shopId}/sync/pull?${qs}`, d.user);
    expect(res.statusCode, res.body).toBe(200);
    const page = syncPullResponseSchema.parse(res.json());
    changes.push(...page.changes);
    cursor = page.cursor;
    if (!page.hasMore) return changes;
  }
  throw new Error('feed did not drain');
}

/** Mark a shop verified (ACTIVE) as the schema owner; ops verification itself is tested in onboarding. */
const verifyShop = (shopId: string) => owner.query(`UPDATE shop.shop SET status = 'ACTIVE' WHERE id = $1`, [shopId]);

const skuRows = (shopId: string) =>
  withShop(h.db, shopId, (tx) => tx.shopSku.findMany({ orderBy: { createdAt: 'asc' } }));
const curationRows = (shopId: string) => withShop(h.db, shopId, (tx) => tx.curationItem.findMany());
const auditCount = (shopId: string, action: string) =>
  withShop(h.db, shopId, (tx) => tx.auditEntry.count({ where: { action } }));

interface Brand {
  substanceIds: string[];
  genericId: string;
  brandId: string;
}

/** A brand pack written as the schema owner (the API cannot write the catalogue). Two salts if `combo`. */
async function seedBrand(
  name: string,
  opts: { units?: number; baseUnit?: string; status?: string; combo?: boolean } = {}
): Promise<Brand> {
  const salts = opts.combo ? ['A', 'B'] : ['A'];
  const substanceIds = salts.map(() => newId());
  const genericId = newId();
  const brandId = newId();
  for (const [i, id] of substanceIds.entries()) {
    await owner.query(
      `INSERT INTO catalog.substance (id, code, inn_name, source, updated_at) VALUES ($1, $2, $3, 'TEST', now())`,
      [id, code(`S-${name}-${salts[i]}`), `${name}ine ${salts[i]} ${tag}`]
    );
  }
  await owner.query(
    `INSERT INTO catalog.generic_product (id, code, dose_form, release_type, route, composition_key, source, updated_at)
     VALUES ($1, $2, 'tablet', 'IR', 'oral', $3, 'TEST', now())`,
    [genericId, code(`G-${name}`), `v1:${code(name)}|tablet|IR`]
  );
  for (const id of substanceIds) {
    await owner.query(
      `INSERT INTO catalog.generic_ingredient (generic_product_id, substance_id, strength_value, strength_unit)
       VALUES ($1, $2, '500', 'mg')`,
      [genericId, id]
    );
  }
  await owner.query(
    `INSERT INTO catalog.brand_product (id, code, generic_product_id, brand_name, manufacturer, pack_type,
       units_per_pack, base_unit, status, source, updated_at)
     VALUES ($1, $2, $3, $4, 'Testwell Labs', 'STRIP', $5, $6::catalog.base_unit, $7::catalog.brand_status, 'TEST', now())`,
    [
      brandId,
      code(`B-${name}`),
      genericId,
      `${name} ${tag}`,
      opts.units ?? 10,
      opts.baseUnit ?? 'TAB',
      opts.status ?? 'ACTIVE'
    ]
  );
  return { substanceIds, genericId, brandId };
}

/** An approved system assignment (not about maker-checker). */
async function classify(targetType: 'SUBSTANCE' | 'BRAND', targetId: string, klass: string) {
  await owner.query(
    `INSERT INTO catalog.schedule_assignment (id, target_type, target_id, class, effective_from, notification_ref,
       state, decided_at) VALUES ($1, $2::catalog.assignment_target, $3, $4::catalog.schedule_class, DATE '2020-01-01',
       'test', 'APPROVED', now())`,
    [newId(), targetType, targetId, klass]
  );
}

type Role = 'REGULATORY_EDITOR' | 'REGULATORY_APPROVER';
const grant = (personId: string, role: Role) =>
  owner.query(`INSERT INTO identity.ops_role_grant (person_id, role, granted_by) VALUES ($1, $2, 'test')`, [
    personId,
    role
  ]);

let editor: User;
let approver: User;
let both: User;
let nobody: User;

beforeAll(async () => {
  h = await createHarness();
  owner = await ownerClient();
  [editor, approver, both, nobody] = await Promise.all([h.login(), h.login(), h.login(), h.login()]);
  await grant(editor.personId, 'REGULATORY_EDITOR');
  await grant(approver.personId, 'REGULATORY_APPROVER');
  await grant(both.personId, 'REGULATORY_EDITOR');
  await grant(both.personId, 'REGULATORY_APPROVER');
});

afterAll(async () => {
  await h?.close();
  await owner?.end();
});

// ── Sync commands ─────────────────────────────────────────────────────────

describe('inventory.addSku', () => {
  it('adds a master pack with the catalogue pack size, audits it, and feeds only allow-listed columns', async () => {
    const d = await ownerDevice();
    const brand = await seedBrand('Feedol', { units: 15 });
    const skuId = newId();
    const r = await pushOne(d, 'inventory.addSku', {
      skuId,
      brandProductId: brand.brandId,
      rack: 'A-3',
      reorderLevelBase: 30
    });
    expect(r).toMatchObject({ status: 'APPLIED', result: { skuId, merged: false } });

    const [row] = await skuRows(d.shopId);
    expect(row).toMatchObject({ id: skuId, brandProductId: brand.brandId, unitsPerPack: 15, baseUnit: 'TAB' });
    expect(await auditCount(d.shopId, 'inventory.sku_added')).toBe(1);

    const changes = (await pullAll(d)).filter((c) => c.entity === 'shop_sku');
    expect(changes).toHaveLength(1);
    const data = changes[0]!.data!;
    expect(Object.keys(data).sort()).toEqual(Object.keys(shopSkuFeedRowSchema.shape).sort());
    expect(shopSkuFeedRowSchema.parse(data)).toMatchObject({
      id: skuId,
      shop_id: d.shopId,
      brand_product_id: brand.brandId,
      rack: 'A-3',
      reorder_level_base: 30,
      active: true
    });
    expect(data).not.toHaveProperty('created_by');
  });

  it('merges a second device adding the same medicine onto the existing item', async () => {
    const d = await ownerDevice();
    const staff = await memberDevice(d, 'STAFF');
    const brand = await seedBrand('Mergeol');
    const first = newId();
    expect(await pushOne(d, 'inventory.addSku', { skuId: first, brandProductId: brand.brandId })).toMatchObject({
      status: 'APPLIED',
      result: { skuId: first, merged: false }
    });
    const second = await pushOne(staff, 'inventory.addSku', { skuId: newId(), brandProductId: brand.brandId });
    expect(second).toMatchObject({ status: 'APPLIED', result: { skuId: first, merged: true } });
    expect(await skuRows(d.shopId)).toHaveLength(1);
    expect(await auditCount(d.shopId, 'inventory.sku_added')).toBe(1);
  });

  it('resolves a merged device id for later ops in the same push batch (sku_alias)', async () => {
    const d = await ownerDevice();
    const staff = await memberDevice(d, 'STAFF');
    const brand = await seedBrand('Batchol');
    const existing = newId();
    await pushOne(d, 'inventory.addSku', { skuId: existing, brandProductId: brand.brandId });
    const localExisting = newId();
    await pushOne(d, 'inventory.addLocalItem', {
      skuId: localExisting,
      name: 'Batch Balm',
      unitsPerPack: 1,
      baseUnit: 'UNIT'
    });

    // The staff device added both offline under its own ids and changed them before it could sync.
    const [mine, myLocal] = [newId(), newId()];
    const results = await push(staff, [
      op(staff, 'inventory.addSku', { skuId: mine, brandProductId: brand.brandId }),
      op(staff, 'inventory.updateSku', { skuId: mine, rack: 'S-4', reorderLevelBase: 20 }),
      op(staff, 'inventory.addLocalItem', { skuId: myLocal, name: 'batch balm', unitsPerPack: 1, baseUnit: 'UNIT' }),
      op(staff, 'inventory.updateSku', { skuId: myLocal, rack: 'S-5' })
    ]);
    expect(results.map((r) => [r.status, r.result])).toEqual([
      ['APPLIED', { skuId: existing, merged: true }],
      ['APPLIED', { skuId: existing }],
      ['APPLIED', { skuId: localExisting, merged: true }],
      ['APPLIED', { skuId: localExisting }]
    ]);
    const rows = await skuRows(d.shopId);
    expect(rows.map((r) => [r.id, r.rack])).toEqual([
      [existing, 'S-4'],
      [localExisting, 'S-5']
    ]);
    expect(rows[0]!.reorderLevelBase).toBe(20);
    const aliases = await withShop(h.db, d.shopId, (tx) =>
      tx.skuAlias.findMany({ orderBy: { createdAt: 'asc' }, select: { aliasId: true, skuId: true } })
    );
    expect(aliases).toEqual([
      { aliasId: mine, skuId: existing },
      { aliasId: myLocal, skuId: localExisting }
    ]);
    // A re-sent add under the merged id is the same item again; under it, another medicine is refused.
    expect(await pushOne(staff, 'inventory.addSku', { skuId: mine, brandProductId: brand.brandId })).toMatchObject({
      status: 'APPLIED',
      result: { skuId: existing, merged: true }
    });
    const other = await seedBrand('Batchother');
    expect(await pushOne(staff, 'inventory.addSku', { skuId: mine, brandProductId: other.brandId })).toMatchObject({
      status: 'REJECTED',
      code: ErrorCode.CONFLICT
    });
    // The alias is not shop data the devices mirror: it never reaches the feed.
    const feed = await pullAll(d);
    expect(JSON.stringify(feed)).not.toContain(mine);
    expect(feed.every((c) => c.entity !== 'sku_alias')).toBe(true);
    // The database refuses an item under an id that was merged away (aliases are one hop).
    const me = meResponseSchema.parse(json(await h.get('/me', d.user)));
    const membershipId = me.memberships.find((m) => m.shopId === d.shopId)!.membershipId;
    await expect(
      withShop(
        h.db,
        d.shopId,
        (
          tx
        ) => tx.$executeRaw`INSERT INTO inventory.shop_sku (shop_id, id, local_name, units_per_pack, base_unit, created_by)
          VALUES (${d.shopId}::uuid, ${mine}::uuid, 'Reuse', 1, 'UNIT', ${membershipId}::uuid)`
      )
    ).rejects.toThrow(/merged onto another item/);
  });

  it("never resolves another shop's alias", async () => {
    const a = await ownerDevice();
    const b = await ownerDevice();
    const brand = await seedBrand('Aliasol');
    await pushOne(a, 'inventory.addSku', { skuId: newId(), brandProductId: brand.brandId });
    const aliasInA = newId();
    expect(await pushOne(a, 'inventory.addSku', { skuId: aliasInA, brandProductId: brand.brandId })).toMatchObject({
      result: { merged: true }
    });
    expect(await pushOne(b, 'inventory.updateSku', { skuId: aliasInA, rack: 'HACKED' })).toMatchObject({
      status: 'REJECTED',
      code: ErrorCode.NOT_FOUND
    });
    expect((await skuRows(a.shopId))[0]!.rack).toBeNull();
  });

  it('ends with one item when two devices add the same medicine at the same time (chaos: race)', async () => {
    const d = await ownerDevice();
    const staff = await memberDevice(d, 'STAFF');
    const brand = await seedBrand('Raceol');
    const results = await Promise.all([
      ...Array.from({ length: 3 }, () =>
        pushOne(d, 'inventory.addSku', { skuId: newId(), brandProductId: brand.brandId })
      ),
      ...Array.from({ length: 3 }, () =>
        pushOne(staff, 'inventory.addSku', { skuId: newId(), brandProductId: brand.brandId })
      )
    ]);
    const rows = await skuRows(d.shopId);
    expect(rows).toHaveLength(1);
    for (const r of results) expect(r).toMatchObject({ status: 'APPLIED', result: { skuId: rows[0]!.id } });
    expect(results.filter((r) => r.result?.merged === false)).toHaveLength(1);
  });

  it('treats a re-sent item id as the same item, and refuses it for a different medicine', async () => {
    const d = await ownerDevice();
    const [a, b] = [await seedBrand('Idemol'), await seedBrand('Otherol')];
    const skuId = newId();
    await pushOne(d, 'inventory.addSku', { skuId, brandProductId: a.brandId });
    expect(await pushOne(d, 'inventory.addSku', { skuId, brandProductId: a.brandId })).toMatchObject({
      status: 'APPLIED',
      result: { skuId, merged: false }
    });
    expect(await pushOne(d, 'inventory.addSku', { skuId, brandProductId: b.brandId })).toMatchObject({
      status: 'REJECTED',
      code: ErrorCode.CONFLICT
    });
    expect(await skuRows(d.shopId)).toHaveLength(1);
  });

  it('refuses unknown and discontinued medicines, and bad payloads', async () => {
    const d = await ownerDevice();
    const gone = await seedBrand('Goneol', { status: 'DISCONTINUED' });
    const results = await push(d, [
      op(d, 'inventory.addSku', { skuId: newId(), brandProductId: newId() }),
      op(d, 'inventory.addSku', { skuId: newId(), brandProductId: gone.brandId }),
      op(d, 'inventory.addSku', { skuId: 'not-a-uuid', brandProductId: gone.brandId }),
      op(d, 'inventory.addSku', { skuId: newId(), brandProductId: gone.brandId, reorderLevelBase: -1 })
    ]);
    expect(results.map((r) => [r.status, r.code])).toEqual([
      ['REJECTED', ErrorCode.NOT_FOUND],
      ['REJECTED', ErrorCode.NOT_FOUND],
      ['REJECTED', ErrorCode.VALIDATION_FAILED],
      ['REJECTED', ErrorCode.VALIDATION_FAILED]
    ]);
    expect(await skuRows(d.shopId)).toHaveLength(0);
  });
});

describe('inventory.addLocalItem', () => {
  const local = (skuId: string, name: string) => ({
    skuId,
    name,
    manufacturer: 'Village Pharma',
    packLabel: '10 tablets',
    unitsPerPack: 10,
    baseUnit: 'TAB',
    composition: 'Paracetamol 500 mg',
    gtin: '89012345678901'
  });

  it('creates a blocked item (no brand) and a PROPOSED curation item in one go', async () => {
    const d = await ownerDevice();
    const skuId = newId();
    expect(await pushOne(d, 'inventory.addLocalItem', local(skuId, 'Gaon  Pain Relief '))).toMatchObject({
      status: 'APPLIED',
      result: { skuId, merged: false }
    });
    const [sku] = await skuRows(d.shopId);
    expect(sku).toMatchObject({ id: skuId, brandProductId: null, localName: 'Gaon Pain Relief', unitsPerPack: 10 });
    const [item] = await curationRows(d.shopId);
    expect(item).toMatchObject({
      shopSkuId: skuId,
      state: 'PROPOSED',
      proposedName: 'Gaon Pain Relief',
      proposedComposition: 'Paracetamol 500 mg',
      gtin: '89012345678901'
    });
    expect(await auditCount(d.shopId, 'inventory.local_item_added')).toBe(1);
    const feed = (await pullAll(d)).filter((c) => c.entity === 'shop_sku');
    expect(feed[0]!.data).toMatchObject({ brand_product_id: null, local_name: 'Gaon Pain Relief' });
  });

  it('merges a duplicate local name (any case or spacing) onto the existing item, with one curation item', async () => {
    const d = await ownerDevice();
    const staff = await memberDevice(d, 'STAFF');
    const first = newId();
    await pushOne(d, 'inventory.addLocalItem', local(first, 'Desi Balm'));
    const again = await pushOne(staff, 'inventory.addLocalItem', local(newId(), '  desi   BALM'));
    expect(again).toMatchObject({ status: 'APPLIED', result: { skuId: first, merged: true } });
    expect(await skuRows(d.shopId)).toHaveLength(1);
    expect(await curationRows(d.shopId)).toHaveLength(1);
    // The same id re-sent with another name is a different item: refused.
    expect(await pushOne(d, 'inventory.addLocalItem', local(first, 'Something Else'))).toMatchObject({
      status: 'REJECTED',
      code: ErrorCode.CONFLICT
    });
  });
});

describe('local item limits and packs', () => {
  const localOp = (d: Device, name: string, unitsPerPack = 1, baseUnit = 'UNIT', skuId = newId()) =>
    op(d, 'inventory.addLocalItem', { skuId, name, unitsPerPack, baseUnit });

  it('treats the same name with a different pack as a different item ("Benadryl" 100 ML vs 50 ML)', async () => {
    const d = await ownerDevice();
    const [big, small] = [newId(), newId()];
    const results = await push(d, [
      localOp(d, 'Benadryl', 100, 'ML', big),
      localOp(d, 'benadryl', 50, 'ML', small),
      localOp(d, 'BENADRYL ', 100, 'ML')
    ]);
    expect(results.map((r) => r.result)).toEqual([
      { skuId: big, merged: false },
      { skuId: small, merged: false },
      { skuId: big, merged: true }
    ]);
    expect((await skuRows(d.shopId)).map((r) => [r.id, r.unitsPerPack])).toEqual([
      [big, 100],
      [small, 50]
    ]);
    // A re-sent id with another pack is a different item: refused.
    expect((await push(d, [localOp(d, 'Benadryl', 60, 'ML', big)]))[0]).toMatchObject({
      status: 'REJECTED',
      code: ErrorCode.CONFLICT
    });
  });

  it(`refuses more than ${LOCAL_ITEM_LIMITS.newPerShopPerDay} new local items per shop per IST day with RATE_LIMITED`, async () => {
    const d = await ownerDevice();
    const ops = Array.from({ length: LOCAL_ITEM_LIMITS.newPerShopPerDay }, (_, i) => localOp(d, `Daycap ${i}`));
    const results = await push(d, ops);
    expect(results.every((r) => r.status === 'APPLIED')).toBe(true);
    const over = await push(d, [localOp(d, 'Daycap over')]);
    expect(over[0]).toMatchObject({ status: 'REJECTED', code: ErrorCode.RATE_LIMITED });
    // A merge onto an existing item creates nothing, so it still works.
    expect((await push(d, [localOp(d, 'daycap 7')]))[0]).toMatchObject({ status: 'APPLIED', result: { merged: true } });
    expect(await curationRows(d.shopId)).toHaveLength(LOCAL_ITEM_LIMITS.newPerShopPerDay);
  });

  it(`refuses a new local item while ${LOCAL_ITEM_LIMITS.openProposalsPerShop} proposals are open`, async () => {
    const d = await ownerDevice();
    const me = meResponseSchema.parse(json(await h.get('/me', d.user)));
    const membershipId = me.memberships.find((m) => m.shopId === d.shopId)!.membershipId;
    // Open proposals from earlier days, written as the schema owner with triggers off for this session only.
    await owner.query('BEGIN');
    try {
      await owner.query('SET LOCAL session_replication_role = replica');
      await owner.query(
        `WITH items AS (
           SELECT gen_random_uuid() AS sku_id, gen_random_uuid() AS item_id, n FROM generate_series(1, $3::int) n)
         , skus AS (
           INSERT INTO inventory.shop_sku (shop_id, id, local_name, units_per_pack, base_unit, created_by)
           SELECT $1, sku_id, 'Old item ' || n, 1, 'UNIT', $2 FROM items RETURNING id)
         INSERT INTO catalog.curation_item (shop_id, id, shop_sku_id, proposed_name, units_per_pack, base_unit, created_at)
         SELECT $1, item_id, sku_id, 'Old item ' || n, 1, 'UNIT', now() - interval '3 days' FROM items`,
        [d.shopId, membershipId, LOCAL_ITEM_LIMITS.openProposalsPerShop]
      );
      await owner.query('COMMIT');
    } catch (err) {
      await owner.query('ROLLBACK');
      throw err;
    }
    expect((await push(d, [localOp(d, 'One too many')]))[0]).toMatchObject({
      status: 'REJECTED',
      code: ErrorCode.RATE_LIMITED
    });
    // Master packs are not limited.
    const brand = await seedBrand('Capfree');
    expect(await pushOne(d, 'inventory.addSku', { skuId: newId(), brandProductId: brand.brandId })).toMatchObject({
      status: 'APPLIED'
    });
  });
});

describe('inventory.updateSku', () => {
  it('changes rack and reorder level; unknown ids and other shops’ ids are NOT_FOUND', async () => {
    const d = await ownerDevice();
    const other = await ownerDevice();
    const brand = await seedBrand('Rackol');
    const mine = newId();
    const theirs = newId();
    await pushOne(d, 'inventory.addSku', { skuId: mine, brandProductId: brand.brandId });
    await pushOne(other, 'inventory.addSku', { skuId: theirs, brandProductId: brand.brandId, rack: 'Z-9' });

    expect(await pushOne(d, 'inventory.updateSku', { skuId: mine, rack: 'B-1', reorderLevelBase: 50 })).toMatchObject({
      status: 'APPLIED',
      result: { skuId: mine }
    });
    expect((await skuRows(d.shopId))[0]).toMatchObject({ rack: 'B-1', reorderLevelBase: 50 });
    expect(await auditCount(d.shopId, 'inventory.sku_updated')).toBe(1);

    const results = await push(d, [
      op(d, 'inventory.updateSku', { skuId: newId(), rack: 'C-1' }),
      op(d, 'inventory.updateSku', { skuId: theirs, rack: 'HACKED', active: false }),
      op(d, 'inventory.updateSku', { skuId: mine })
    ]);
    expect(results.map((r) => [r.status, r.code])).toEqual([
      ['REJECTED', ErrorCode.NOT_FOUND],
      ['REJECTED', ErrorCode.NOT_FOUND],
      ['REJECTED', ErrorCode.VALIDATION_FAILED]
    ]);
    expect((await skuRows(other.shopId))[0]).toMatchObject({ rack: 'Z-9', active: true });

    // Clearing the rack works; a no-op update is applied without a new audit entry.
    await pushOne(d, 'inventory.updateSku', { skuId: mine, rack: null });
    await pushOne(d, 'inventory.updateSku', { skuId: mine, rack: null });
    expect((await skuRows(d.shopId))[0]!.rack).toBeNull();
    expect(await auditCount(d.shopId, 'inventory.sku_updated')).toBe(2);
  });

  it('lets staff add and arrange stock, but only the owner or pharmacist deactivates', async () => {
    const d = await ownerDevice();
    const staff = await memberDevice(d, 'STAFF');
    const unverifiedPharmacist = await memberDevice(d, 'PHARMACIST');
    const brand = await seedBrand('Activol');
    const skuId = newId();
    expect((await pushOne(staff, 'inventory.addSku', { skuId, brandProductId: brand.brandId })).status).toBe('APPLIED');
    expect((await pushOne(staff, 'inventory.updateSku', { skuId, rack: 'S-1' })).status).toBe('APPLIED');
    expect(await pushOne(staff, 'inventory.updateSku', { skuId, active: false })).toMatchObject({
      status: 'REJECTED',
      code: ErrorCode.FORBIDDEN
    });
    // The PHARMACIST role alone is not enough: the duty comes from an ops-verified registration.
    expect(await pushOne(unverifiedPharmacist, 'inventory.updateSku', { skuId, active: false })).toMatchObject({
      status: 'REJECTED',
      code: ErrorCode.FORBIDDEN
    });
    expect((await skuRows(d.shopId))[0]!.active).toBe(true);

    expect((await pushOne(d, 'inventory.updateSku', { skuId, active: false })).status).toBe('APPLIED');
    // With the old item inactive, adding the medicine again creates a new item (no merge onto an inactive one) ...
    const fresh = newId();
    expect(await pushOne(staff, 'inventory.addSku', { skuId: fresh, brandProductId: brand.brandId })).toMatchObject({
      result: { skuId: fresh, merged: false }
    });
    // ... and the old one cannot come back while the new one is active.
    expect(await pushOne(d, 'inventory.updateSku', { skuId, active: true })).toMatchObject({
      status: 'REJECTED',
      code: ErrorCode.CONFLICT
    });
  });

  it('applies the same rule to local items: a deactivated name can be added again, but not revived twice', async () => {
    const d = await ownerDevice();
    const old = newId();
    const item = { name: 'Haldi Lep', unitsPerPack: 1, baseUnit: 'UNIT' };
    await pushOne(d, 'inventory.addLocalItem', { skuId: old, ...item });
    expect((await pushOne(d, 'inventory.updateSku', { skuId: old, active: false })).status).toBe('APPLIED');
    const fresh = newId();
    expect(await pushOne(d, 'inventory.addLocalItem', { skuId: fresh, ...item, name: 'HALDI LEP' })).toMatchObject({
      result: { skuId: fresh, merged: false }
    });
    expect(await pushOne(d, 'inventory.updateSku', { skuId: old, active: true })).toMatchObject({
      status: 'REJECTED',
      code: ErrorCode.CONFLICT
    });
    expect((await pushOne(d, 'inventory.updateSku', { skuId: fresh, active: false })).status).toBe('APPLIED');
    expect((await pushOne(d, 'inventory.updateSku', { skuId: old, active: true })).status).toBe('APPLIED');
  });

  it('does not let a temporary agent sync at all', async () => {
    const d = await ownerDevice();
    const agent = await memberDevice(d, 'AGENT_TEMP');
    const res = await h.post(`/shops/${d.shopId}/sync/push`, agent.user, {
      deviceId: agent.deviceId,
      ops: [op(agent, 'inventory.addLocalItem', { skuId: newId(), name: 'X', unitsPerPack: 1, baseUnit: 'UNIT' })]
    });
    expect(res.statusCode).toBe(403);
    expect(await skuRows(d.shopId)).toHaveLength(0);
  });
});

// ── Tenant isolation in the database (cross-tenant suite) ─────────────────

describe('tenant isolation for shop items and curation items', () => {
  let a: Device;
  let b: Device;
  let aSku: string;
  let aMembership: string;

  beforeAll(async () => {
    a = await ownerDevice();
    b = await ownerDevice();
    aSku = newId();
    await pushOne(a, 'inventory.addLocalItem', {
      skuId: aSku,
      name: 'Isolation Item',
      unitsPerPack: 1,
      baseUnit: 'UNIT'
    });
    const me = meResponseSchema.parse(json(await h.get('/me', a.user)));
    aMembership = me.memberships.find((m) => m.shopId === a.shopId)!.membershipId;
  });

  it('hides both tables outside a shop context and across shops', async () => {
    expect(await h.db.shopSku.count()).toBe(0);
    expect(await h.db.curationItem.count()).toBe(0);
    await withShop(h.db, b.shopId, async (tx) => {
      expect(await tx.shopSku.findMany({ where: { id: aSku } })).toHaveLength(0);
      expect(await tx.curationItem.findMany({ where: { shopSkuId: aSku } })).toHaveLength(0);
    });
    expect(await skuRows(a.shopId)).toHaveLength(1);
    expect(await curationRows(a.shopId)).toHaveLength(1);
  });

  it("rejects writing or changing another shop's rows", async () => {
    await expect(
      withShop(h.db, b.shopId, (tx) =>
        tx.shopSku.create({
          data: {
            shopId: a.shopId,
            id: newId(),
            localName: 'Planted',
            unitsPerPack: 1,
            baseUnit: 'UNIT',
            createdBy: aMembership
          }
        })
      )
    ).rejects.toThrow();
    await expect(
      withShop(h.db, b.shopId, (tx) =>
        tx.curationItem.create({
          data: {
            shopId: a.shopId,
            id: newId(),
            shopSkuId: aSku,
            proposedName: 'Planted',
            unitsPerPack: 1,
            baseUnit: 'UNIT'
          }
        })
      )
    ).rejects.toThrow();
    const updated = await withShop(h.db, b.shopId, (tx) =>
      tx.shopSku.updateMany({ where: { shopId: a.shopId, id: aSku }, data: { rack: 'HACKED', active: false } })
    );
    expect(updated.count).toBe(0);
    expect((await skuRows(a.shopId))[0]).toMatchObject({ rack: null, active: true });
  });

  it('isolates merge aliases by row-level security and keeps them append-only', async () => {
    const brand = await seedBrand('Rlsalias');
    await pushOne(a, 'inventory.addSku', { skuId: newId(), brandProductId: brand.brandId });
    const alias = newId();
    expect(await pushOne(a, 'inventory.addSku', { skuId: alias, brandProductId: brand.brandId })).toMatchObject({
      result: { merged: true }
    });
    // No shop context, or another shop: nothing visible, even without a WHERE on shop_id.
    expect(await h.db.skuAlias.count()).toBe(0);
    await withShop(h.db, b.shopId, async (tx) => {
      expect(await tx.$queryRaw<unknown[]>`SELECT * FROM inventory.sku_alias`).toEqual([]);
    });
    const [target] = await withShop(h.db, a.shopId, (tx) => tx.skuAlias.findMany({ where: { aliasId: alias } }));
    expect(target).toBeDefined();
    // Shop B cannot plant an alias into shop A (which would redirect A's ops), nor into its own shop pointing at A's item.
    await expect(
      withShop(h.db, b.shopId, (tx) =>
        tx.skuAlias.create({ data: { shopId: a.shopId, aliasId: newId(), skuId: target!.skuId } })
      )
    ).rejects.toThrow();
    await expect(
      withShop(h.db, b.shopId, (tx) =>
        tx.skuAlias.create({ data: { shopId: b.shopId, aliasId: newId(), skuId: target!.skuId } })
      )
    ).rejects.toThrow();
    // Append-only for the app role.
    await expect(
      withShop(h.db, a.shopId, (tx) => tx.$executeRaw`UPDATE inventory.sku_alias SET sku_id = sku_id`)
    ).rejects.toThrow(/permission denied/);
    await expect(withShop(h.db, a.shopId, (tx) => tx.$executeRaw`DELETE FROM inventory.sku_alias`)).rejects.toThrow(
      /permission denied/
    );
  });

  it('never lets a shop decide its own curation item or link its own item to a brand', async () => {
    const brand = await seedBrand('Selflink');
    // No ops role: the update policy hides the row.
    const decided = await withShop(h.db, a.shopId, (tx) =>
      tx.curationItem.updateMany({ where: { shopSkuId: aSku }, data: { state: 'REJECTED' } })
    );
    expect(decided.count).toBe(0);
    await expect(
      withShop(h.db, a.shopId, (tx) =>
        tx.shopSku.updateMany({ where: { id: aSku }, data: { brandProductId: brand.brandId } })
      )
    ).rejects.toThrow(/approved curation link/);
    // What an item is cannot change at all (no column grant).
    await expect(
      withShop(
        h.db,
        a.shopId,
        (tx) => tx.$executeRaw`UPDATE inventory.shop_sku SET units_per_pack = 99 WHERE id = ${aSku}::uuid`
      )
    ).rejects.toThrow(/permission denied/);
    await expect(
      withShop(h.db, a.shopId, (tx) => tx.$executeRaw`DELETE FROM inventory.shop_sku WHERE id = ${aSku}::uuid`)
    ).rejects.toThrow(/permission denied/);
  });
});

// ── Curation queue (ops maker-checker) ────────────────────────────────────

describe('curation queue', () => {
  /** A shop with one local item waiting for curation; returns the queue item. */
  async function localItem(name: string, opts: { units?: number; verified?: boolean } = {}) {
    const d = await ownerDevice();
    if (opts.verified !== false) await verifyShop(d.shopId);
    const skuId = newId();
    await pushOne(d, 'inventory.addLocalItem', {
      skuId,
      name,
      unitsPerPack: opts.units ?? 10,
      baseUnit: 'TAB'
    });
    const [row] = await curationRows(d.shopId);
    return { d, skuId, itemId: row!.id };
  }

  /** A classified (Schedule H salt), active brand pack of 10 tablets. */
  async function classifiedBrand(name: string) {
    const brand = await seedBrand(name);
    await classify('SUBSTANCE', brand.substanceIds[0]!, 'H');
    return brand;
  }

  const propose = (user: User, itemId: string, brandProductId: string) =>
    h.post(`/ops/catalog/curation/${itemId}/propose-link`, user, { brandProductId });
  const approve = (user: User, itemId: string) => h.post(`/ops/catalog/curation/${itemId}/approve`, user);
  const reject = (user: User, itemId: string, reason = 'OTHER') =>
    h.post(`/ops/catalog/curation/${itemId}/reject`, user, { reason, note: 'checked' });

  it('needs a regulatory ops role', async () => {
    const { itemId } = await localItem('Roleless');
    expect((await h.get('/ops/catalog/curation')).statusCode).toBe(401);
    expect((await h.get('/ops/catalog/curation', nobody)).statusCode).toBe(403);
    const brand = await classifiedBrand('Rolelessbrand');
    expect((await propose(approver, itemId, brand.brandId)).statusCode).toBe(403); // approver is not an editor
    expect((await approve(editor, itemId)).statusCode).toBe(403);
    expect((await reject(nobody, itemId)).statusCode).toBe(403);
    expect((await approve(approver, 'not-a-uuid')).statusCode).toBe(404);
    expect((await approve(approver, newId())).statusCode).toBe(404);
  });

  it('editor proposes, the same person cannot approve, a different approver links the item', async () => {
    const { d, skuId, itemId } = await localItem('Linkable');
    const brand = await classifiedBrand('Linkbrand');
    // Not linked yet: no brand on the shop item.
    const before = (await pullAll(d)).filter((c) => c.entity === 'shop_sku');

    expect((await propose(both, itemId, brand.brandId)).statusCode).toBe(204);
    expect((await propose(editor, itemId, brand.brandId)).statusCode).toBe(409); // already moved on
    const self = await approve(both, itemId);
    expect(self.statusCode).toBe(403);
    expect(json(self).code).toBe(ErrorCode.FOUR_EYES_REQUIRED);
    expect((await skuRows(d.shopId))[0]!.brandProductId).toBeNull();

    const genBefore = Number((await h.redis.get(CATALOG_RULES.offlineVersionGenerationKey)) ?? 0);
    expect((await approve(approver, itemId)).statusCode).toBe(204);
    expect(Number(await h.redis.get(CATALOG_RULES.offlineVersionGenerationKey))).toBe(genBefore + 1);
    expect((await skuRows(d.shopId))[0]).toMatchObject({ id: skuId, brandProductId: brand.brandId });
    const [item] = await curationRows(d.shopId);
    expect(item).toMatchObject({ state: 'LINKED', linkProposedBy: both.personId, decidedBy: approver.personId });
    expect(await auditCount(d.shopId, 'curation.link_proposed')).toBe(1);
    expect(await auditCount(d.shopId, 'curation.linked')).toBe(1);

    // The link reaches the shop's devices through the feed.
    const after = (await pullAll(d)).filter((c) => c.entity === 'shop_sku');
    expect(after.length).toBe(before.length + 1);
    expect(after.at(-1)!.data).toMatchObject({ id: skuId, brand_product_id: brand.brandId });
    expect((await approve(approver, itemId)).statusCode).toBe(409);
  });

  it('enforces four eyes in the database too, not only in the API', async () => {
    const { d, itemId } = await localItem('Dbfoureyes');
    const brand = await classifiedBrand('Dbfoureyesbrand');
    expect((await propose(both, itemId, brand.brandId)).statusCode).toBe(204);
    await expect(
      withOpsInShop(h.db, d.shopId, both.personId, (tx) =>
        tx.curationItem.updateMany({
          where: { id: itemId },
          data: { state: 'LINKED', decidedBy: both.personId, decidedAt: new Date() }
        })
      )
    ).rejects.toThrow(/four eyes/);
    // Nor can someone link the shop item without an approved curation decision of their own.
    await expect(
      withOpsInShop(h.db, d.shopId, approver.personId, (tx) =>
        tx.shopSku.updateMany({ where: { brandProductId: null }, data: { brandProductId: brand.brandId } })
      )
    ).rejects.toThrow(/approved curation link/);
  });

  it('refuses the link with CONFLICT when the shop already has that medicine; rejecting as DUPLICATE works', async () => {
    const { d, itemId } = await localItem('Dupelocal');
    const brand = await classifiedBrand('Dupebrand');
    await pushOne(d, 'inventory.addSku', { skuId: newId(), brandProductId: brand.brandId });
    expect((await propose(editor, itemId, brand.brandId)).statusCode).toBe(204);
    const res = await approve(approver, itemId);
    expect(res.statusCode).toBe(409);
    expect(json(res).code).toBe(ErrorCode.CONFLICT);
    expect((await curationRows(d.shopId))[0]!.state).toBe('LINK_PROPOSED');

    expect((await reject(approver, itemId, 'DUPLICATE')).statusCode).toBe(204);
    const [item] = await curationRows(d.shopId);
    expect(item).toMatchObject({ state: 'REJECTED', rejectReason: 'DUPLICATE', rejectNote: 'checked' });
    expect(await auditCount(d.shopId, 'curation.rejected')).toBe(1);
  });

  it('rejects an open item; a rejected item cannot move again and its shop item stays blocked', async () => {
    const { d, itemId } = await localItem('Rejectme');
    const brand = await classifiedBrand('Rejectbrand');
    expect((await h.post(`/ops/catalog/curation/${itemId}/reject`, editor, { reason: 'BAD' })).statusCode).toBe(400);
    expect((await reject(editor, itemId, 'NOT_A_MEDICINE')).statusCode).toBe(204);
    expect((await reject(approver, itemId)).statusCode).toBe(409);
    expect((await propose(editor, itemId, brand.brandId)).statusCode).toBe(409);
    expect((await skuRows(d.shopId))[0]!.brandProductId).toBeNull();
  });

  it('only links to an active, fully classified pack of the same size', async () => {
    const { itemId } = await localItem('Picky');
    const unclassified = await seedBrand('Unclassbrand');
    const partial = await seedBrand('Partialbrand', { combo: true });
    await classify('SUBSTANCE', partial.substanceIds[0]!, 'OTC'); // the second salt is not classified
    const other = await seedBrand('Bigpack', { units: 15 });
    await classify('BRAND', other.brandId, 'OTC');
    const gone = await seedBrand('Gonebrand', { status: 'DISCONTINUED' });
    await classify('BRAND', gone.brandId, 'OTC');

    for (const [brandId, status] of [
      [unclassified.brandId, 400],
      [partial.brandId, 400],
      [other.brandId, 400],
      [gone.brandId, 404],
      [newId(), 404]
    ] as const) {
      expect((await propose(editor, itemId, brandId)).statusCode, brandId).toBe(status);
    }
  });

  it('keeps ops people out of their own shops', async () => {
    const { d, itemId } = await localItem('Insider');
    const brand = await classifiedBrand('Insiderbrand');
    const phone = editor.phone;
    expect((await h.post(`/shops/${d.shopId}/staff`, d.user, { phone, role: 'STAFF' })).statusCode).toBe(201);
    const res = await propose(editor, itemId, brand.brandId);
    expect(res.statusCode).toBe(403);
    expect(json(res).code).toBe(ErrorCode.FOUR_EYES_REQUIRED);
  });

  const queueIds = async (user: User) => {
    const ids: string[] = [];
    let after: string | null = null;
    for (let i = 0; i < 1000; i++) {
      const qs: URLSearchParams = new URLSearchParams({ state: 'PROPOSED', limit: '200', ...(after ? { after } : {}) });
      const page: { items: CurationItem[]; next: string | null } = json(
        await h.get(`/ops/catalog/curation?${qs}`, user)
      );
      ids.push(...page.items.map((x) => x.id));
      after = page.next;
      if (!after) return ids;
    }
    throw new Error('queue did not end');
  };

  it('shows and acts only on items of verified shops (unverified shops cannot flood the queue)', async () => {
    const { d, itemId } = await localItem('Unverified', { verified: false });
    const brand = await classifiedBrand('Unverifiedbrand');
    // Written for the shop, invisible to the catalogue team.
    expect(await curationRows(d.shopId)).toHaveLength(1);
    expect(await queueIds(editor)).not.toContain(itemId);
    expect((await propose(editor, itemId, brand.brandId)).statusCode).toBe(404);
    expect((await reject(editor, itemId)).statusCode).toBe(404);
    await verifyShop(d.shopId);
    expect(await queueIds(editor)).toContain(itemId);
    expect((await propose(editor, itemId, brand.brandId)).statusCode).toBe(204);
    // A shop that is suspended later drops out again, also for the approval.
    await owner.query(`UPDATE shop.shop SET status = 'SUSPENDED' WHERE id = $1`, [d.shopId]);
    expect((await approve(approver, itemId)).statusCode).toBe(404);
    expect((await skuRows(d.shopId))[0]!.brandProductId).toBeNull();
  });

  it('drops an open item from the queue while its shop item is inactive, and brings it back on reactivation', async () => {
    const { d, skuId, itemId } = await localItem('Deactivated');
    const brand = await classifiedBrand('Deactivatedbrand');
    expect(await queueIds(editor)).toContain(itemId);
    expect((await pushOne(d, 'inventory.updateSku', { skuId, active: false })).status).toBe('APPLIED');
    expect(await queueIds(editor)).not.toContain(itemId);
    expect((await propose(editor, itemId, brand.brandId)).statusCode).toBe(404);
    expect((await pushOne(d, 'inventory.updateSku', { skuId, active: true })).status).toBe('APPLIED');
    expect(await queueIds(editor)).toContain(itemId);
    expect((await propose(editor, itemId, brand.brandId)).statusCode).toBe(204);
  });

  it('re-checks the pack inside the approving transaction', async () => {
    const { d, itemId } = await localItem('Recheck');
    const brand = await classifiedBrand('Recheckbrand');
    expect((await propose(editor, itemId, brand.brandId)).statusCode).toBe(204);
    await owner.query(`UPDATE catalog.brand_product SET status = 'DISCONTINUED' WHERE id = $1`, [brand.brandId]);
    expect((await approve(approver, itemId)).statusCode).toBe(404);
    expect((await curationRows(d.shopId))[0]!.state).toBe('LINK_PROPOSED');
    expect((await skuRows(d.shopId))[0]!.brandProductId).toBeNull();
  });

  it('withOpsInShop refuses a person without an active ops role', async () => {
    const { d } = await localItem('Noops');
    await expect(withOpsInShop(h.db, d.shopId, nobody.personId, (tx) => tx.curationItem.count())).rejects.toMatchObject(
      { code: ErrorCode.FORBIDDEN }
    );
    expect(
      await withOpsInShop(h.db, d.shopId, editor.personId, (tx) =>
        tx.curationItem.count({ where: { shopId: d.shopId } })
      )
    ).toBe(1);
  });

  it('lists the queue by state with keyset paging', async () => {
    const ids = [];
    for (const n of ['Pagea', 'Pageb', 'Pagec']) ids.push((await localItem(n)).itemId);
    const seen: CurationItem[] = [];
    let after: string | null = null;
    for (let i = 0; i < 1000; i++) {
      const qs = new URLSearchParams({ state: 'PROPOSED', limit: '2', ...(after ? { after } : {}) });
      const res = await h.get(`/ops/catalog/curation?${qs}`, editor);
      expect(res.statusCode, res.body).toBe(200);
      const page = json<{ items: unknown[]; next: string | null }>(res);
      expect(page.items.length).toBeLessThanOrEqual(2);
      seen.push(...page.items.map((x) => curationItemSchema.parse(x)));
      after = page.next;
      if (!after) break;
    }
    const seenIds = seen.map((s) => s.id);
    expect(seenIds).toEqual([...seenIds].sort());
    expect(new Set(seenIds).size).toBe(seenIds.length);
    for (const id of ids) expect(seenIds).toContain(id);
    expect(seen.every((s) => s.state === 'PROPOSED')).toBe(true);
    expect((await h.get('/ops/catalog/curation?state=NOPE', editor)).statusCode).toBe(400);
  });
});

// ── Offline catalogue ─────────────────────────────────────────────────────

describe('GET /catalog/offline', () => {
  let d: Device;

  beforeAll(async () => {
    d = await ownerDevice();
    await pullAll(d); // registers the device for sync in its shop
  });

  const offline = (user: User, qs: Record<string, string>) =>
    h.get(`/catalog/offline?${new URLSearchParams(qs)}`, user);

  async function page(user: User, qs: Record<string, string> = {}, device = d): Promise<OfflineCatalogPage> {
    const res = await offline(user, { deviceId: device.deviceId, ...qs });
    expect(res.statusCode, res.body).toBe(200);
    return offlineCatalogPageSchema.parse(res.json());
  }

  it('is for registered, bound sync devices only', async () => {
    expect((await h.get('/catalog/offline')).statusCode).toBe(401);
    expect((await offline(nobody, { deviceId: newId() })).statusCode).toBe(403); // no shop at all
    const agent = await memberDevice(await ownerDevice(), 'AGENT_TEMP');
    expect((await offline(agent.user, { deviceId: agent.deviceId })).statusCode).toBe(403);
    expect((await offline(d.user, { deviceId: d.deviceId, limit: '0' })).statusCode).toBe(400);
    expect((await offline(d.user, { deviceId: d.deviceId, limit: '1001' })).statusCode).toBe(400);
    expect((await offline(d.user, {})).statusCode).toBe(400);

    // Another device id than the one this login is bound to.
    const other = await offline(d.user, { deviceId: newId() });
    expect(other.statusCode).toBe(403);
    expect(json(other).code).toBe(ErrorCode.DEVICE_MISMATCH);
    // Bound, but never synced in the shop: not registered yet.
    const fresh = await ownerDevice();
    const unregistered = await offline(fresh.user, { deviceId: fresh.deviceId });
    expect(unregistered.statusCode).toBe(403);
    expect(json(unregistered).code).toBe(ErrorCode.DEVICE_MISMATCH);
    await pullAll(fresh);
    expect((await page(fresh.user, { limit: '1' }, fresh)).items.length).toBeLessThanOrEqual(1);
    // Removed from the shop: refused again.
    await owner.query(`UPDATE sync.device SET revoked_at = now() WHERE shop_id = $1 AND id = $2`, [
      fresh.shopId,
      fresh.deviceId
    ]);
    const revoked = await offline(fresh.user, { deviceId: fresh.deviceId });
    expect(revoked.statusCode).toBe(403);
    expect(json(revoked).code).toBe(ErrorCode.DEVICE_MISMATCH);
  });

  it('limits pages per person per minute and per IST day, before any database work', async () => {
    const e = await ownerDevice();
    await pullAll(e);
    expect((await page(e.user, { limit: '1' }, e)).items.length).toBeLessThanOrEqual(1);
    await h.redis.set(`rl:catalog-offline:${e.user.personId}`, String(120), 'EX', 60);
    const minute = await offline(e.user, { deviceId: e.deviceId, limit: '1' });
    expect(minute.statusCode).toBe(429);
    expect(json(minute).code).toBe(ErrorCode.RATE_LIMITED);
    await h.redis.del(`rl:catalog-offline:${e.user.personId}`);
    await h.redis.set(`rl:catalog-offline-day:${e.user.personId}:${today}`, String(1500), 'EX', 3600);
    const day = await offline(e.user, { deviceId: e.deviceId, limit: '1' });
    expect(day.statusCode).toBe(429);
    expect(json(day).code).toBe(ErrorCode.RATE_LIMITED);
    // Counted before the device check: even a request for a foreign device is limited, not looked up.
    const foreign = await offline(e.user, { deviceId: newId() });
    expect(foreign.statusCode).toBe(429);
  });

  it('pages through every active pack in id order, with classes that fail closed', async () => {
    const plain = await seedBrand('Offplain');
    const h1 = await seedBrand('Offh');
    await classify('SUBSTANCE', h1.substanceIds[0]!, 'H');
    const partial = await seedBrand('Offpartial', { combo: true });
    await classify('SUBSTANCE', partial.substanceIds[0]!, 'OTC');
    const gone = await seedBrand('Offgone', { status: 'DISCONTINUED' });

    const items: OfflineCatalogPage['items'] = [];
    let after: string | undefined;
    let version: string | undefined;
    for (let i = 0; i < 500; i++) {
      const p = await page(d.user, { limit: '7', ...(after ? { after } : {}) });
      expect(p.items.length).toBeLessThanOrEqual(7);
      expect(p.classesAsOf).toBe(today);
      version ??= p.catalogVersion;
      expect(p.catalogVersion).toBe(version);
      items.push(...p.items);
      if (!p.next) break;
      expect(p.next).toBe(p.items.at(-1)!.id);
      after = p.next;
    }
    const ids = items.map((x) => x.id);
    expect(ids).toEqual([...ids].sort());
    expect(new Set(ids).size).toBe(ids.length);
    const { rows } = await owner.query(`SELECT count(*)::int AS n FROM catalog.brand_product WHERE status = 'ACTIVE'`);
    expect(items).toHaveLength(rows[0].n);

    const byId = new Map(items.map((x) => [x.id, x]));
    expect(byId.get(plain.brandId)).toMatchObject({ classes: ['UNCLASSIFIED'], unitsPerPack: 10, baseUnit: 'TAB' });
    expect(byId.get(h1.brandId)).toMatchObject({ classes: ['H'], genericProductId: h1.genericId });
    expect(byId.get(partial.brandId)!.classes).toEqual(['UNCLASSIFIED']);
    expect(byId.has(gone.brandId)).toBe(false);
  });

  it('changes catalogVersion when a classification is approved (not when it is only proposed)', async () => {
    const brand = await seedBrand('Offversion');
    const v1 = (await page(d.user, { limit: '1' })).catalogVersion;
    expect((await page(d.user, { limit: '1' })).catalogVersion).toBe(v1);

    const proposed = await h.post('/ops/regulatory/assignments', editor, {
      targetType: 'BRAND',
      targetId: brand.brandId,
      class: 'OTC',
      effectiveFrom: today,
      notificationRef: 'test'
    });
    expect(proposed.statusCode, proposed.body).toBe(201);
    expect((await page(d.user, { limit: '1' })).catalogVersion).toBe(v1);

    const decided = await h.post(
      `/ops/regulatory/assignments/${json<{ id: string }>(proposed).id}/decision`,
      approver,
      {
        decision: 'APPROVE'
      }
    );
    expect(decided.statusCode, decided.body).toBe(204);
    expect((await page(d.user, { limit: '1' })).catalogVersion).not.toBe(v1);
    const all = [];
    let cursor: string | undefined;
    for (let i = 0; i < 100; i++) {
      const p = await page(d.user, { limit: '1000', ...(cursor ? { after: cursor } : {}) });
      all.push(...p.items);
      if (!p.next) break;
      cursor = p.next;
    }
    expect(all.find((x) => x.id === brand.brandId)?.classes).toEqual(['OTC']);
  });

  it('serves a cached version until a change is approved (the approval invalidates it at once)', async () => {
    const v1 = (await page(d.user, { limit: '1' })).catalogVersion;
    // A classification written behind the API's back (no invalidation): the cached version stands.
    const quiet = await seedBrand('Offcached');
    await classify('BRAND', quiet.brandId, 'OTC');
    expect((await page(d.user, { limit: '1' })).catalogVersion).toBe(v1);
    // An approval through the API bumps the generation: the next page carries a new version.
    const loud = await seedBrand('Offloud');
    const proposed = await h.post('/ops/regulatory/assignments', editor, {
      targetType: 'BRAND',
      targetId: loud.brandId,
      class: 'OTC',
      effectiveFrom: today,
      notificationRef: 'test'
    });
    expect(proposed.statusCode, proposed.body).toBe(201);
    const id = json<{ id: string }>(proposed).id;
    expect(
      (await h.post(`/ops/regulatory/assignments/${id}/decision`, approver, { decision: 'APPROVE' })).statusCode
    ).toBe(204);
    expect((await page(d.user, { limit: '1' })).catalogVersion).not.toBe(v1);
  });

  describe('version over time (service with a fixed clock)', () => {
    const at = (day: string) =>
      createCatalogService({ db: h.db, redis: h.redis, log: h.app.log, now: () => new Date(`${day}T06:30:00Z`) });
    const versionOn = async (day: string) => {
      const service = at(day);
      await service.invalidateOfflineVersion(); // compute from the database, not an earlier cached value
      return service.offlinePage({ deviceId: d.deviceId, limit: 1 });
    };

    it('stays the same across midnight when no classification starts or ends', async () => {
      const [a, b] = [await versionOn('2098-03-10'), await versionOn('2098-03-11')];
      expect(a.classesAsOf).toBe('2098-03-10');
      expect(b.classesAsOf).toBe('2098-03-11');
      expect(b.catalogVersion).toBe(a.catalogVersion);
    });

    it('changes on the day a forward-dated classification becomes effective, and says when that is', async () => {
      const brand = await seedBrand('Offfuture');
      await owner.query(
        `INSERT INTO catalog.schedule_assignment (id, target_type, target_id, class, effective_from, notification_ref,
           state, decided_at) VALUES ($1, 'BRAND', $2, 'H', DATE '2099-05-01', 'test', 'APPROVED', now())`,
        [newId(), brand.brandId]
      );
      const before = await versionOn('2099-04-30');
      const on = await versionOn('2099-05-01');
      const later = await versionOn('2099-05-02');
      expect(before.classesValidUntil).toBe('2099-05-01');
      expect(on.catalogVersion).not.toBe(before.catalogVersion);
      expect(later.catalogVersion).toBe(on.catalogVersion);
      expect(later.classesValidUntil).toBeNull();
      const classesOn = async (day: string) => {
        const service = at(day);
        let after: string | undefined;
        for (let i = 0; i < 100; i++) {
          const p = await service.offlinePage({ deviceId: d.deviceId, limit: 1000, ...(after ? { after } : {}) });
          const hit = p.items.find((x) => x.id === brand.brandId);
          if (hit) return hit.classes;
          if (!p.next) return undefined;
          after = p.next;
        }
        return undefined;
      };
      expect(await classesOn('2099-04-30')).toEqual(['UNCLASSIFIED']);
      expect(await classesOn('2099-05-01')).toEqual(['H']);
    });
  });
});
