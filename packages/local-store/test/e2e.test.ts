import {
  addLocalItemCommandSchema,
  addSkuCommandSchema,
  syncPullResponseSchema,
  updateSkuCommandSchema,
  type ShopSkuFeedRow,
  type SyncChange,
  type SyncOp,
  type SyncOpResult,
  type SyncPullQuery,
  type SyncPullResponse,
  type SyncPushBody,
  type SyncPushResponse
} from '@chemist/contracts';
import { createHlc, createSyncEngine, type SyncTransport } from '@chemist/sync-core';
import { describe, expect, it } from 'vitest';
import {
  SqliteCursorStore,
  SqliteOutboxStore,
  addLocalItem,
  addSku,
  applyChanges,
  applyPushResults,
  getStoredVersion,
  listShopSkus,
  refreshCatalog,
  resolveSkuId,
  updateSku,
  withPushResults,
  type ApplyReport,
  type LocalDb,
  type ShopItemsContext
} from '../src/index.js';
import { ADAPTERS, DEVICE, SHOP, T0, fakeCatalog, openMigrated, pack, uuid } from './helpers.js';

const DOLO = pack({ brandName: 'Dolo 650', compositionKey: 'PARACETAMOL:650mg|tablet|IR' });
const CALPOL = pack({ brandName: 'Calpol 500', compositionKey: 'PARACETAMOL:500mg|tablet|IR' });
const SERVER_TIME = '2026-12-26T10:00:00.000Z';

/** Minimal server for the inventory commands, following the R1-S1 spec (merge on duplicate brand / local name). */
class FakeServer implements SyncTransport {
  readonly skus = new Map<string, ShopSkuFeedRow>();
  readonly feed: SyncChange[] = [];
  readonly stored = new Map<string, SyncOpResult>();
  readonly batches: SyncOp[][] = [];
  /** Device id -> server id, written when an add merges (inventory.sku_alias on the real server). */
  readonly aliases = new Map<string, string>();
  loseNextResponse = false;
  private version = 100;

  private resolve(skuId: string): ShopSkuFeedRow | undefined {
    return this.skus.get(skuId) ?? this.skus.get(this.aliases.get(skuId) ?? '');
  }

  private write(row: ShopSkuFeedRow): void {
    this.skus.set(row.id, row);
    this.version += 1;
    this.feed.push({ entity: 'shop_sku', id: row.id, version: String(this.version), op: 'UPSERT', data: { ...row } });
  }

  /** A change for an entity this app version does not know, as a newer server would send. */
  emitNewEntity(entity: string, id: string): void {
    this.version += 1;
    this.feed.push({ entity, id, version: String(this.version), op: 'UPSERT', data: { id, qty_base: 30 } });
  }

  /** Another device's addSku, already applied on the server. */
  addFromOtherDevice(brandProductId: string): string {
    const id = uuid(this.skus.size + 1, '0190c000');
    this.write(this.row(id, { brand_product_id: brandProductId }));
    return id;
  }

  private row(id: string, fields: Partial<ShopSkuFeedRow>): ShopSkuFeedRow {
    return {
      shop_id: SHOP,
      id,
      brand_product_id: null,
      local_name: null,
      local_manufacturer: null,
      local_pack_label: null,
      units_per_pack: 15,
      base_unit: 'TAB',
      rack: null,
      reorder_level_base: 0,
      active: true,
      created_at: SERVER_TIME,
      updated_at: SERVER_TIME,
      ...fields
    };
  }

  private apply(op: SyncOp): SyncOpResult {
    const active = [...this.skus.values()].filter((s) => s.active);
    switch (op.type) {
      case 'inventory.addSku': {
        const cmd = addSkuCommandSchema.parse(op.payload);
        const existing = active.find((s) => s.brand_product_id === cmd.brandProductId);
        if (existing) {
          this.aliases.set(cmd.skuId, existing.id);
          return { opId: op.opId, status: 'APPLIED', result: { skuId: existing.id, merged: true } };
        }
        this.write(
          this.row(cmd.skuId, {
            brand_product_id: cmd.brandProductId,
            rack: cmd.rack ?? null,
            reorder_level_base: cmd.reorderLevelBase ?? 0
          })
        );
        return { opId: op.opId, status: 'APPLIED', result: { skuId: cmd.skuId, merged: false } };
      }
      case 'inventory.addLocalItem': {
        const cmd = addLocalItemCommandSchema.parse(op.payload);
        const existing = active.find(
          (s) => s.brand_product_id === null && s.local_name?.toLowerCase() === cmd.name.toLowerCase()
        );
        if (existing) {
          this.aliases.set(cmd.skuId, existing.id);
          return { opId: op.opId, status: 'APPLIED', result: { skuId: existing.id, merged: true } };
        }
        this.write(
          this.row(cmd.skuId, {
            local_name: cmd.name,
            units_per_pack: cmd.unitsPerPack,
            base_unit: cmd.baseUnit
          })
        );
        return { opId: op.opId, status: 'APPLIED', result: { skuId: cmd.skuId, merged: false } };
      }
      case 'inventory.updateSku': {
        const cmd = updateSkuCommandSchema.parse(op.payload);
        const sku = this.resolve(cmd.skuId);
        if (!sku) return { opId: op.opId, status: 'REJECTED', code: 'NOT_FOUND' };
        this.write({
          ...sku,
          ...(cmd.rack !== undefined ? { rack: cmd.rack } : {}),
          ...(cmd.reorderLevelBase !== undefined ? { reorder_level_base: cmd.reorderLevelBase } : {}),
          ...(cmd.active !== undefined ? { active: cmd.active } : {})
        });
        return { opId: op.opId, status: 'APPLIED' };
      }
      default:
        return { opId: op.opId, status: 'REJECTED', code: 'VALIDATION_FAILED' };
    }
  }

  async push(shopId: string, body: SyncPushBody): Promise<SyncPushResponse> {
    expect(shopId).toBe(SHOP);
    this.batches.push(structuredClone(body.ops));
    const results = body.ops.map((op): SyncOpResult => {
      const seen = this.stored.get(op.opId);
      if (seen) {
        const { status, ...rest } = seen;
        return { ...rest, status: 'DUPLICATE', originalStatus: status === 'REJECTED' ? 'REJECTED' : 'APPLIED' };
      }
      const result = this.apply(op);
      this.stored.set(op.opId, result);
      return result;
    });
    if (this.loseNextResponse) {
      this.loseNextResponse = false;
      throw new TypeError('Failed to fetch');
    }
    return { results, serverTime: SERVER_TIME };
  }

  async pull(shopId: string, query: SyncPullQuery): Promise<SyncPullResponse> {
    expect(shopId).toBe(SHOP);
    const start = query.cursor ? Number(query.cursor.slice(1)) : 0;
    const changes = this.feed.slice(start, start + query.limit);
    const next = start + changes.length;
    // Parsed with the wire contract, as the real transport does.
    return syncPullResponseSchema.parse({
      changes,
      cursor: `c${next}`,
      hasMore: next < this.feed.length,
      serverTime: SERVER_TIME
    });
  }
}

async function setup(adapter = ADAPTERS[0]!, maxPushBytes?: number) {
  const db: LocalDb = await openMigrated(adapter);
  await refreshCatalog(db, fakeCatalog([DOLO, CALPOL]), { deviceId: DEVICE });
  const server = new FakeServer();
  const applyReports: ApplyReport[] = [];
  let n = 0;
  const ctx: ShopItemsContext = {
    db,
    clock: createHlc(DEVICE, () => T0),
    shopId: SHOP,
    newId: () => uuid(++n, '0190d000')
  };
  const engine = createSyncEngine({
    shopId: SHOP,
    deviceId: DEVICE,
    outbox: new SqliteOutboxStore(db),
    cursors: new SqliteCursorStore(db),
    transport: withPushResults(server, async (ops, results) => {
      await applyPushResults(db, SHOP, ops, results);
    }),
    applyChanges: async (changes) => {
      applyReports.push(await applyChanges(db, SHOP, changes));
    },
    pullLimit: 2,
    random: () => 0,
    ...(maxPushBytes !== undefined ? { maxPushBytes } : {})
  });
  return { db, ctx, server, engine, applyReports };
}

describe.each(ADAPTERS)('offline add -> push -> pull on $name', (adapter) => {
  it('confirms device-made items through the feed', async () => {
    const { db, ctx, server, engine } = await setup(adapter);
    const sku = await addSku(ctx, { brandProductId: DOLO.id, rack: 'B2' });
    const local = await addLocalItem(ctx, { name: 'Gripe Water', unitsPerPack: 150, baseUnit: 'ML' });
    expect((await listShopSkus(db, SHOP)).map((i) => i.syncState)).toEqual(['PENDING', 'PENDING']);

    const report = await engine.syncOnce();
    expect(report).toMatchObject({ pushed: 2, rejected: 0, pulled: 2, pendingOps: 0 });
    expect(report.error).toBeUndefined();
    const items = await listShopSkus(db, SHOP);
    expect(items.map((i) => [i.id, i.name, i.syncState, i.blocked])).toEqual([
      [sku.skuId, 'Dolo 650', 'SYNCED', false],
      [local.skuId, 'Gripe Water', 'SYNCED', true]
    ]);
    expect(await getStoredVersion(db, SHOP, 'shop_sku', sku.skuId)).toBe('101');
    expect(await new SqliteCursorStore(db).get(SHOP)).toBe('c2');

    // A change made later travels the same way and the mirror follows the server.
    await updateSku(ctx, { skuId: sku.skuId, rack: 'C1' });
    await engine.syncOnce();
    expect(server.skus.get(sku.skuId)?.rack).toBe('C1');
    expect(items.length).toBe(2);
    expect((await listShopSkus(db, SHOP))[0]).toMatchObject({ rack: 'C1', syncState: 'SYNCED' });
    expect(await getStoredVersion(db, SHOP, 'shop_sku', sku.skuId)).toBe('103');
  });

  it('skips a feed entity this app version does not know, applies the rest of the page and moves on', async () => {
    const { db, ctx, server, engine, applyReports } = await setup(adapter);
    const first = await addSku(ctx, { brandProductId: DOLO.id });
    await engine.syncOnce();
    // A newer server (a later sprint) now also sends stock batches, in the middle of a page.
    const batchId = uuid(77, '0190e000');
    server.emitNewEntity('stock_batch', batchId);
    const second = await addLocalItem(ctx, { name: 'Gripe Water', unitsPerPack: 150, baseUnit: 'ML' });
    applyReports.length = 0;

    const report = await engine.syncOnce();
    expect(report.error).toBeUndefined();
    expect(report).toMatchObject({ pushed: 1, pulled: 2, hasMore: false });
    expect(applyReports).toEqual([
      { upserted: 1, deleted: 0, stale: 0, unknown: [{ entity: 'stock_batch', id: batchId }], invalid: [] }
    ]);
    expect((await listShopSkus(db, SHOP)).map((i) => [i.id, i.syncState])).toEqual([
      [first.skuId, 'SYNCED'],
      [second.skuId, 'SYNCED']
    ]);
    expect(await new SqliteCursorStore(db).get(SHOP)).toBe(`c${server.feed.length}`);
    // Nothing is left behind: the next round pulls nothing.
    expect(await engine.syncOnce()).toMatchObject({ pulled: 0 });
  });

  it('re-points a merged addSku to the server id, and the queued update follows it', async () => {
    // One op per push request, so the update is pushed after the merge result has been handled.
    const { db, ctx, server, engine } = await setup(adapter, 1);
    const serverId = server.addFromOtherDevice(DOLO.id);
    const mine = await addSku(ctx, { brandProductId: DOLO.id, rack: 'mine' });
    await updateSku(ctx, { skuId: mine.skuId, reorderLevelBase: 60 });

    const report = await engine.syncOnce();
    expect(report).toMatchObject({ pushed: 2, rejected: 0, pendingOps: 0 });
    expect(server.batches.map((b) => b.map((op) => [op.type, op.payload.skuId]))).toEqual([
      [['inventory.addSku', mine.skuId]],
      [['inventory.updateSku', serverId]]
    ]);
    expect(server.skus.size).toBe(1);
    expect(server.skus.get(serverId)?.reorder_level_base).toBe(60);
    const items = await listShopSkus(db, SHOP);
    expect(items.map((i) => [i.id, i.reorderLevelBase, i.syncState])).toEqual([[serverId, 60, 'SYNCED']]);
    expect(await resolveSkuId(db, SHOP, mine.skuId)).toBe(serverId);
  });

  it('applies an update pushed in the same batch as its merged add, and re-points the device afterwards', async () => {
    const { db, ctx, server, engine } = await setup(adapter);
    const serverId = server.addFromOtherDevice(DOLO.id);
    const mine = await addSku(ctx, { brandProductId: DOLO.id });
    await updateSku(ctx, { skuId: mine.skuId, rack: 'same-batch' });

    const report = await engine.syncOnce();
    expect(report).toMatchObject({ pushed: 2, rejected: 0, pendingOps: 0 });
    // One request with the device's own id in both ops; the server resolves the second one through its alias.
    expect(server.batches.map((b) => b.map((op) => [op.type, op.payload.skuId]))).toEqual([
      [
        ['inventory.addSku', mine.skuId],
        ['inventory.updateSku', mine.skuId]
      ]
    ]);
    expect(server.skus.get(serverId)?.rack).toBe('same-batch');
    expect((await listShopSkus(db, SHOP)).map((i) => [i.id, i.rack, i.syncState])).toEqual([
      [serverId, 'same-batch', 'SYNCED']
    ]);
    expect(await resolveSkuId(db, SHOP, mine.skuId)).toBe(serverId);
  });

  it('handles the merge result again after a lost push response (DUPLICATE with the stored result)', async () => {
    const { db, ctx, server, engine } = await setup(adapter);
    const serverId = server.addFromOtherDevice(CALPOL.id);
    const mine = await addSku(ctx, { brandProductId: CALPOL.id });
    server.loseNextResponse = true;
    const first = await engine.syncOnce();
    expect(first.error?.kind).toBe('NETWORK');
    expect(first.pendingOps).toBe(1);

    const second = await engine.syncOnce();
    expect(second).toMatchObject({ pushed: 1, pendingOps: 0 });
    expect(second.error).toBeUndefined();
    expect((await listShopSkus(db, SHOP, { includeInactive: true })).map((i) => [i.id, i.syncState])).toEqual([
      [serverId, 'SYNCED']
    ]);
    expect(await resolveSkuId(db, SHOP, mine.skuId)).toBe(serverId);
  });

  it('keeps a refused add visible as REJECTED with its reason in the outbox', async () => {
    const { db, ctx, server, engine } = await setup(adapter);
    const sku = await addSku(ctx, { brandProductId: DOLO.id });
    server.stored.set(sku.op!.opId, { opId: sku.op!.opId, status: 'REJECTED', code: 'CONFLICT' });
    const report = await engine.syncOnce();
    expect(report).toMatchObject({ pushed: 0, rejected: 1, pendingOps: 0 });
    // Kept (inactive) so the user sees what was refused; it is no longer an item of the shop.
    expect(await listShopSkus(db, SHOP)).toEqual([]);
    expect((await listShopSkus(db, SHOP, { includeInactive: true }))[0]).toMatchObject({
      syncState: 'REJECTED',
      active: false
    });
    expect(await new SqliteOutboxStore(db).listRejected()).toMatchObject([{ op: { opId: sku.op!.opId } }]);
  });
});
