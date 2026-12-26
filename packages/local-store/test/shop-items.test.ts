import type { SyncOp, SyncOpResult } from '@chemist/contracts';
import { createHlc } from '@chemist/sync-core';
import { describe, expect, it } from 'vitest';
import {
  LocalStoreError,
  SqliteOutboxStore,
  addLocalItem,
  addSku,
  applyChanges,
  applyPushResults,
  discardRejectedItems,
  getShopSku,
  listShopSkus,
  refreshCatalog,
  resolveSkuId,
  searchShopSkus,
  updateSku,
  type LocalDb,
  type ShopItemsContext
} from '../src/index.js';
import { ADAPTERS, DEVICE, OTHER_SHOP, SHOP, T0, fakeCatalog, faultyDb, openMigrated, pack, uuid } from './helpers.js';

const DOLO = pack({ brandName: 'Dolo 650', compositionKey: 'PARACETAMOL:650mg|tablet|IR' });
const CALPOL = pack({ brandName: 'Calpol 500', compositionKey: 'PARACETAMOL:500mg|tablet|IR', unitsPerPack: 10 });
const MYSTERY = pack({ brandName: 'Mystery Tonic', classes: ['UNCLASSIFIED'], baseUnit: 'ML', unitsPerPack: 200 });

let ids = 0;
function nextId(): string {
  ids += 1;
  return uuid(ids, '0190d000');
}

async function setup(adapter = ADAPTERS[0]!): Promise<{ db: LocalDb; ctx: ShopItemsContext }> {
  const db = await openMigrated(adapter);
  await refreshCatalog(db, fakeCatalog([DOLO, CALPOL, MYSTERY]), { deviceId: DEVICE });
  const ctx: ShopItemsContext = {
    db,
    clock: createHlc(DEVICE, () => T0),
    shopId: SHOP,
    now: () => new Date('2026-12-26T10:00:00.000Z'),
    newId: nextId
  };
  return { db, ctx };
}

async function pending(db: LocalDb): Promise<SyncOp[]> {
  return new SqliteOutboxStore(db).listPending(100);
}

function applied(op: SyncOp, result?: Record<string, unknown>): SyncOpResult {
  return { opId: op.opId, status: 'APPLIED', ...(result ? { result } : {}) };
}

describe.each(ADAPTERS)('shop items on $name', (adapter) => {
  it('addSku writes the row and enqueues the command together', async () => {
    const { db, ctx } = await setup(adapter);
    const result = await addSku(ctx, { brandProductId: DOLO.id, rack: 'B2', reorderLevelBase: 30 });
    expect(result.merged).toBe(false);
    expect(result.op).toMatchObject({
      type: 'inventory.addSku',
      payload: { skuId: result.skuId, brandProductId: DOLO.id, rack: 'B2', reorderLevelBase: 30 }
    });
    expect(await pending(db)).toEqual([result.op]);
    const [item] = await listShopSkus(db, SHOP);
    expect(item).toMatchObject({
      id: result.skuId,
      name: 'Dolo 650',
      local: false,
      unitsPerPack: 15,
      baseUnit: 'TAB',
      rack: 'B2',
      reorderLevelBase: 30,
      active: true,
      classes: ['H'],
      blocked: false,
      blockedReason: null,
      syncState: 'PENDING'
    });
  });

  it('addSku for a brand the shop already has returns it, merged, without a second command', async () => {
    const { db, ctx } = await setup(adapter);
    const first = await addSku(ctx, { brandProductId: DOLO.id });
    const second = await addSku(ctx, { brandProductId: DOLO.id, rack: 'X' });
    expect(second).toEqual({ skuId: first.skuId, merged: true, op: null });
    expect(await pending(db)).toHaveLength(1);
  });

  it('addSku refuses bad input and brands missing from the catalogue, writing nothing', async () => {
    const { db, ctx } = await setup(adapter);
    await expect(addSku(ctx, { brandProductId: 'not-a-uuid' })).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    await expect(addSku(ctx, { brandProductId: DOLO.id, reorderLevelBase: -1 })).rejects.toMatchObject({
      code: 'INVALID_INPUT'
    });
    await expect(addSku(ctx, { brandProductId: DOLO.id, reorderLevelBase: 1.5 })).rejects.toMatchObject({
      code: 'INVALID_INPUT'
    });
    const missing = await addSku(ctx, { brandProductId: uuid(999) }).catch((e: unknown) => e);
    expect(missing).toBeInstanceOf(LocalStoreError);
    expect(missing).toMatchObject({ code: 'NOT_IN_CATALOG' });
    expect(await listShopSkus(db, SHOP, { includeInactive: true })).toEqual([]);
    expect(await pending(db)).toEqual([]);
  });

  it('is atomic: when the command cannot be enqueued, the row is not written either', async () => {
    const { db, ctx } = await setup(adapter);
    const faulty = { ...ctx, db: faultyDb(db, (sql) => sql.startsWith('INSERT INTO outbox')) };
    await expect(addSku(faulty, { brandProductId: DOLO.id })).rejects.toThrow('injected');
    await expect(addLocalItem(faulty, { name: 'Gripe Water', unitsPerPack: 1, baseUnit: 'UNIT' })).rejects.toThrow(
      'injected'
    );
    expect(await listShopSkus(db, SHOP, { includeInactive: true })).toEqual([]);
    const sku = await addSku(ctx, { brandProductId: DOLO.id });
    await expect(updateSku(faulty, { skuId: sku.skuId, rack: 'Z9' })).rejects.toThrow('injected');
    expect((await getShopSku(db, SHOP, sku.skuId))?.rack).toBeNull();
  });

  it('a local item is blocked until linked; a duplicate name (any case) is merged', async () => {
    const { db, ctx } = await setup(adapter);
    const result = await addLocalItem(ctx, {
      name: 'Gripe Water',
      manufacturer: 'Local Pharma',
      packLabel: '150 ml',
      unitsPerPack: 150,
      baseUnit: 'ML',
      composition: 'dill oil',
      gtin: '89012345'
    });
    expect(result.op?.type).toBe('inventory.addLocalItem');
    expect(result.op?.payload).toMatchObject({ name: 'Gripe Water', composition: 'dill oil', gtin: '89012345' });
    const item = await getShopSku(db, SHOP, result.skuId);
    expect(item).toMatchObject({
      name: 'Gripe Water',
      manufacturer: 'Local Pharma',
      packLabel: '150 ml',
      local: true,
      classes: ['UNCLASSIFIED'],
      blocked: true,
      blockedReason: 'LOCAL_UNLINKED'
    });
    const again = await addLocalItem(ctx, { name: 'GRIPE  WATER', unitsPerPack: 150, baseUnit: 'ML' });
    expect(again).toEqual({ skuId: result.skuId, merged: true, op: null });
  });

  it('merges local items only with the same pack ("Benadryl" 100 ML and 50 ML are two items)', async () => {
    const { db, ctx } = await setup(adapter);
    const big = await addLocalItem(ctx, { name: 'Benadryl', unitsPerPack: 100, baseUnit: 'ML' });
    const small = await addLocalItem(ctx, { name: 'benadryl', unitsPerPack: 50, baseUnit: 'ML' });
    expect(small.merged).toBe(false);
    expect(small.skuId).not.toBe(big.skuId);
    expect(await addLocalItem(ctx, { name: 'BENADRYL', unitsPerPack: 100, baseUnit: 'ML' })).toMatchObject({
      skuId: big.skuId,
      merged: true
    });
    expect((await listShopSkus(db, SHOP)).map((i) => i.unitsPerPack).sort()).toEqual([100, 50]);
  });

  it('blocks prescription items while the cached classes are stale (STALE_CLASSES), and not OTC ones', async () => {
    const db = await openMigrated(adapter);
    const otc = pack({ brandName: 'Vicks Action', classes: ['OTC'] });
    const rx = pack({ brandName: 'Azithral 500', classes: ['H'] });
    await refreshCatalog(db, fakeCatalog([otc, rx], 'v1', '2026-12-26', '2026-12-30'), { deviceId: DEVICE });
    const ctx: ShopItemsContext = { db, clock: createHlc(DEVICE, () => T0), shopId: SHOP, newId: nextId };
    await addSku(ctx, { brandProductId: otc.id });
    await addSku(ctx, { brandProductId: rx.id });
    const reasons = async (day: string) =>
      (await listShopSkus(db, SHOP, { now: () => new Date(`${day}T06:00:00Z`) })).map((i) => [i.name, i.blockedReason]);
    expect(await reasons('2026-12-29')).toEqual([
      ['Azithral 500', null],
      ['Vicks Action', null]
    ]);
    // A dated classification change is due on the 30th: the cached H may be out of date.
    expect(await reasons('2026-12-30')).toEqual([
      ['Azithral 500', 'STALE_CLASSES'],
      ['Vicks Action', null]
    ]);
    const item = await getShopSku(db, SHOP, (await listShopSkus(db, SHOP))[0]!.id, {
      now: () => new Date('2027-01-10T06:00:00Z')
    });
    expect(item).toMatchObject({ blocked: true, blockedReason: 'STALE_CLASSES' });
    // A refresh that confirms the classes makes them fresh again.
    await refreshCatalog(db, fakeCatalog([otc, rx], 'v1', '2026-12-30', null), { deviceId: DEVICE });
    expect(await reasons('2026-12-31')).toEqual([
      ['Azithral 500', null],
      ['Vicks Action', null]
    ]);
  });

  it('fails closed: unclassified brands and brands missing from the cache are blocked', async () => {
    const { db, ctx } = await setup(adapter);
    const mystery = await addSku(ctx, { brandProductId: MYSTERY.id });
    expect(await getShopSku(db, SHOP, mystery.skuId)).toMatchObject({
      blocked: true,
      blockedReason: 'UNCLASSIFIED',
      classes: ['UNCLASSIFIED']
    });
    const orphan = uuid(77, '0190e000');
    await applyChanges(db, SHOP, [
      {
        entity: 'shop_sku',
        id: orphan,
        version: '1',
        op: 'UPSERT',
        data: {
          shop_id: SHOP,
          id: orphan,
          brand_product_id: uuid(555, '0190f000'),
          local_name: null,
          local_manufacturer: null,
          local_pack_label: null,
          units_per_pack: 10,
          base_unit: 'TAB',
          rack: null,
          reorder_level_base: 0,
          active: true,
          created_at: '2026-12-26T10:00:00Z',
          updated_at: '2026-12-26T10:00:00Z'
        }
      }
    ]);
    expect(await getShopSku(db, SHOP, orphan)).toMatchObject({
      blocked: true,
      blockedReason: 'NOT_IN_CATALOG',
      syncState: 'SYNCED'
    });
  });

  it('updateSku changes the row optimistically and enqueues; unknown and other-shop ids are NOT_FOUND', async () => {
    const { db, ctx } = await setup(adapter);
    const sku = await addSku(ctx, { brandProductId: CALPOL.id });
    const op = await updateSku(ctx, { skuId: sku.skuId, rack: 'C3', reorderLevelBase: 100 });
    expect(op).toMatchObject({
      type: 'inventory.updateSku',
      payload: { skuId: sku.skuId, rack: 'C3', reorderLevelBase: 100 }
    });
    expect(await getShopSku(db, SHOP, sku.skuId)).toMatchObject({ rack: 'C3', reorderLevelBase: 100 });
    await updateSku(ctx, { skuId: sku.skuId, rack: null, active: false });
    expect(await listShopSkus(db, SHOP)).toEqual([]);
    expect(await listShopSkus(db, SHOP, { includeInactive: true })).toMatchObject([{ rack: null, active: false }]);
    await expect(updateSku(ctx, { skuId: uuid(4242), rack: 'A' })).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(updateSku({ ...ctx, shopId: OTHER_SHOP }, { skuId: sku.skuId, rack: 'A' })).rejects.toMatchObject({
      code: 'NOT_FOUND'
    });
    await expect(updateSku(ctx, { skuId: sku.skuId })).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    expect(await pending(db)).toHaveLength(3);
  });

  it('lists and searches only this shop, by name prefix, then contains, then composition', async () => {
    const { db, ctx } = await setup(adapter);
    await addSku(ctx, { brandProductId: DOLO.id });
    await addSku(ctx, { brandProductId: CALPOL.id });
    await addLocalItem(ctx, { name: 'Paracip Local', unitsPerPack: 10, baseUnit: 'TAB' });
    await addLocalItem(
      { ...ctx, shopId: OTHER_SHOP },
      { name: 'Paracetamol Other Shop', unitsPerPack: 10, baseUnit: 'TAB' }
    );
    expect((await listShopSkus(db, SHOP)).map((i) => i.name)).toEqual(['Calpol 500', 'Dolo 650', 'Paracip Local']);
    expect((await searchShopSkus(db, SHOP, 'PARA')).map((i) => i.name)).toEqual([
      'Paracip Local',
      'Calpol 500',
      'Dolo 650'
    ]);
    expect((await searchShopSkus(db, SHOP, 'dolo650')).map((i) => i.name)).toEqual(['Dolo 650']);
    expect((await searchShopSkus(db, SHOP, 'ol 6')).map((i) => i.name)).toEqual(['Dolo 650']);
    expect((await searchShopSkus(db, SHOP, 'paracetamol 500')).map((i) => i.name)).toEqual(['Calpol 500']);
    expect(await searchShopSkus(db, SHOP, ' ')).toEqual([]);
  });
});

describe.each(ADAPTERS)('push results on $name', (adapter) => {
  it('re-points a merged SKU to the server id, rewrites later pending ops and records the alias', async () => {
    const { db, ctx } = await setup(adapter);
    const local = await addSku(ctx, { brandProductId: DOLO.id, rack: 'mine' });
    const later = await updateSku(ctx, { skuId: local.skuId, reorderLevelBase: 45 });
    const serverId = uuid(9001, '0190c000');
    const report = await applyPushResults(
      db,
      SHOP,
      [local.op!],
      [applied(local.op!, { skuId: serverId, merged: true })]
    );
    expect(report).toEqual({ merged: [{ localId: local.skuId, serverId }], refused: [] });
    expect(await getShopSku(db, SHOP, local.skuId)).toBeUndefined();
    expect(await getShopSku(db, SHOP, serverId)).toMatchObject({ name: 'Dolo 650', syncState: 'PENDING' });
    const ops = await pending(db);
    expect(ops.find((op) => op.opId === later.opId)?.payload.skuId).toBe(serverId);
    expect(ops.find((op) => op.opId === local.op!.opId)?.payload.skuId).toBe(local.skuId);
    expect(await resolveSkuId(db, SHOP, local.skuId)).toBe(serverId);
    // Updating through the old id now lands on the server's row.
    expect((await updateSku(ctx, { skuId: local.skuId, rack: 'R1' })).payload.skuId).toBe(serverId);
    // Handling the same result again (DUPLICATE after a lost response) is harmless.
    await applyPushResults(
      db,
      SHOP,
      [local.op!],
      [
        {
          opId: local.op!.opId,
          status: 'DUPLICATE',
          originalStatus: 'APPLIED',
          result: { skuId: serverId, merged: true }
        }
      ]
    );
    expect((await listShopSkus(db, SHOP)).map((i) => i.id)).toEqual([serverId]);
  });

  it('never rewrites an op the server already recorded in the same batch (its payload hash is stored)', async () => {
    const { db, ctx } = await setup(adapter);
    const local = await addSku(ctx, { brandProductId: DOLO.id });
    const sameBatch = await updateSku(ctx, { skuId: local.skuId, rack: 'S1' });
    const retried = await updateSku(ctx, { skuId: local.skuId, rack: 'S2' });
    const notSent = await updateSku(ctx, { skuId: local.skuId, rack: 'S3' });
    const serverId = uuid(9003, '0190c000');
    await applyPushResults(
      db,
      SHOP,
      [local.op!, sameBatch, retried],
      [
        applied(local.op!, { skuId: serverId, merged: true }),
        applied(sameBatch, { skuId: serverId }),
        { opId: retried.opId, status: 'RETRY' }
      ]
    );
    const ops = await pending(db);
    // Recorded on the server: kept as sent (the server resolves the device id through its alias).
    expect(ops.find((op) => op.opId === sameBatch.opId)?.payload.skuId).toBe(local.skuId);
    // Not recorded (RETRY) or not sent yet: rewritten to the server id.
    expect(ops.find((op) => op.opId === retried.opId)?.payload.skuId).toBe(serverId);
    expect(ops.find((op) => op.opId === notSent.opId)?.payload.skuId).toBe(serverId);
  });

  it('drops the local row when the server row is already on the device', async () => {
    const { db, ctx } = await setup(adapter);
    const local = await addLocalItem(ctx, { name: 'Gripe Water', unitsPerPack: 150, baseUnit: 'ML' });
    const serverId = uuid(9002, '0190c000');
    await db.execute(
      `INSERT INTO shop_sku (id, shop_id, local_name, units_per_pack, base_unit, active, created_at, updated_at, _version)
       VALUES (?, ?, 'gripe water', 150, 'ML', 0, 'x', 'x', '5')`,
      [serverId, SHOP]
    );
    await applyPushResults(db, SHOP, [local.op!], [applied(local.op!, { skuId: serverId, merged: true })]);
    expect((await listShopSkus(db, SHOP, { includeInactive: true })).map((i) => i.id)).toEqual([serverId]);
  });

  it('marks refused adds so the UI can show them, and stops updates to them', async () => {
    const { db, ctx } = await setup(adapter);
    const sku = await addSku(ctx, { brandProductId: CALPOL.id });
    const report = await applyPushResults(
      db,
      SHOP,
      [sku.op!],
      [{ opId: sku.op!.opId, status: 'REJECTED', code: 'VALIDATION_FAILED' }]
    );
    expect(report.refused).toEqual([sku.skuId]);
    expect((await getShopSku(db, SHOP, sku.skuId))?.syncState).toBe('REJECTED');
    await expect(updateSku(ctx, { skuId: sku.skuId, rack: 'A' })).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('a refused add is inactive and never merged onto; discardRejectedItems removes it and its refused ops', async () => {
    const { db, ctx } = await setup(adapter);
    const outbox = new SqliteOutboxStore(db);
    const refused = await addLocalItem(ctx, { name: 'Gripe Water', unitsPerPack: 150, baseUnit: 'ML' });
    const kept = await addSku(ctx, { brandProductId: DOLO.id });
    await outbox.markRejected(refused.op!.opId, 'RATE_LIMITED', 'Too many new local items today');
    await applyPushResults(
      db,
      SHOP,
      [refused.op!],
      [{ opId: refused.op!.opId, status: 'REJECTED', code: 'RATE_LIMITED' }]
    );
    expect(await getShopSku(db, SHOP, refused.skuId)).toMatchObject({ syncState: 'REJECTED', active: false });
    // Adding the same item again makes a new item instead of merging onto the refused one.
    const again = await addLocalItem(ctx, { name: 'Gripe Water', unitsPerPack: 150, baseUnit: 'ML' });
    expect(again.merged).toBe(false);
    expect(again.skuId).not.toBe(refused.skuId);

    expect(await discardRejectedItems(db, SHOP)).toEqual({ items: [refused.skuId], ops: 1 });
    expect(await getShopSku(db, SHOP, refused.skuId)).toBeUndefined();
    expect(await outbox.listRejected()).toEqual([]);
    expect((await pending(db)).map((op) => op.opId)).toEqual([kept.op!.opId, again.op!.opId]);
    expect(await discardRejectedItems(db, SHOP)).toEqual({ items: [], ops: 0 });
  });

  it('ignores plain APPLIED results and other command types', async () => {
    const { db, ctx } = await setup(adapter);
    const sku = await addSku(ctx, { brandProductId: DOLO.id });
    const upd = await updateSku(ctx, { skuId: sku.skuId, rack: 'Q' });
    const report = await applyPushResults(
      db,
      SHOP,
      [sku.op!, upd],
      [applied(sku.op!, { skuId: sku.skuId, merged: false }), applied(upd, { skuId: uuid(1), merged: true })]
    );
    expect(report).toEqual({ merged: [], refused: [] });
    expect((await listShopSkus(db, SHOP)).map((i) => i.id)).toEqual([sku.skuId]);
  });
});
