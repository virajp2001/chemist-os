import type { ShopSkuFeedRow, SyncChange } from '@chemist/contracts';
import { describe, expect, it } from 'vitest';
import { applyChanges, getStoredVersion, type LocalDb } from '../src/index.js';
import { ADAPTERS, OTHER_SHOP, SHOP, faultyDb, openMigrated, uuid } from './helpers.js';

const SKU = uuid(1, '0190e000');

function skuRow(overrides: Partial<ShopSkuFeedRow> = {}): ShopSkuFeedRow {
  return {
    shop_id: SHOP,
    id: SKU,
    brand_product_id: null,
    local_name: 'Gripe Water',
    local_manufacturer: null,
    local_pack_label: '150 ml',
    units_per_pack: 150,
    base_unit: 'ML',
    rack: 'A1',
    reorder_level_base: 300,
    active: true,
    created_at: '2026-12-26T10:00:00.000Z',
    updated_at: '2026-12-26T10:00:00.000Z',
    ...overrides
  };
}

function upsert(entity: string, id: string, version: string, data: Record<string, unknown>): SyncChange {
  return { entity, id, version, op: 'UPSERT', data };
}

function del(entity: string, id: string, version: string): SyncChange {
  return { entity, id, version, op: 'DELETE', data: null };
}

async function rack(db: LocalDb, id = SKU): Promise<string | null | undefined> {
  const rows = await db.query<{ rack: string | null }>('SELECT rack FROM shop_sku WHERE shop_id = ? AND id = ?', [
    SHOP,
    id
  ]);
  return rows[0] === undefined ? undefined : rows[0].rack;
}

describe.each(ADAPTERS)('applyChanges on $name', (adapter) => {
  it('mirrors every feed entity with its device-visible columns and version', async () => {
    const db = await openMigrated(adapter);
    const membership = uuid(2);
    const report = await applyChanges(db, SHOP, [
      upsert('shop', SHOP, '10', {
        id: SHOP,
        name: 'Sharma Medical',
        status: 'ACTIVE',
        tier: 'FREE',
        district_lgd_code: 512,
        location_accuracy_m: null,
        verified_at: null,
        created_at: '2026-12-01T00:00:00Z'
      }),
      upsert('membership', membership, '11', {
        shop_id: SHOP,
        id: membership,
        person_id: uuid(3),
        role: 'OWNER',
        active: true,
        created_at: '2026-12-01T00:00:00Z'
      }),
      upsert('pharmacist', uuid(4), '12', { shop_id: SHOP, id: uuid(4), full_name: 'R. Sharma', active: false }),
      upsert('drug_licence', uuid(5), '13', { shop_id: SHOP, id: uuid(5), form: '20B', valid_to: '2030-01-01' }),
      upsert('shop_sku', SKU, '14', skuRow())
    ]);
    expect(report).toEqual({ upserted: 5, deleted: 0, stale: 0, unknown: [], invalid: [] });
    expect(await db.query('SELECT name, district_lgd_code, location_accuracy_m, _version FROM shop')).toEqual([
      { name: 'Sharma Medical', district_lgd_code: 512, location_accuracy_m: null, _version: '10' }
    ]);
    expect(await db.query('SELECT role, active FROM membership')).toEqual([{ role: 'OWNER', active: 1 }]);
    expect(await db.query('SELECT active FROM pharmacist')).toEqual([{ active: 0 }]);
    expect(await db.query('SELECT form, valid_to FROM drug_licence')).toEqual([
      { form: '20B', valid_to: '2030-01-01' }
    ]);
    expect(await db.query('SELECT units_per_pack, active, _version, _local_state, _norm_name FROM shop_sku')).toEqual([
      { units_per_pack: 150, active: 1, _version: '14', _local_state: 'SYNCED', _norm_name: 'gripewater' }
    ]);
  });

  it('applies only newer versions: replays and older writes are ignored, across pages and within one', async () => {
    const db = await openMigrated(adapter);
    await applyChanges(db, SHOP, [upsert('shop_sku', SKU, '5', skuRow({ rack: 'v5' }))]);
    // Same page delivered again (crash before the cursor was saved), and an older write arriving late.
    const replay = await applyChanges(db, SHOP, [
      upsert('shop_sku', SKU, '5', skuRow({ rack: 'replayed' })),
      upsert('shop_sku', SKU, '4', skuRow({ rack: 'v4' }))
    ]);
    expect(replay.stale).toBe(1);
    expect(await rack(db)).toBe('v5');
    // Within one page the newest wins, whatever the order.
    await applyChanges(db, SHOP, [
      upsert('shop_sku', SKU, '9', skuRow({ rack: 'v9' })),
      upsert('shop_sku', SKU, '7', skuRow({ rack: 'v7' }))
    ]);
    expect(await rack(db)).toBe('v9');
    expect(await getStoredVersion(db, SHOP, 'shop_sku', SKU)).toBe('9');
  });

  it('compares versions as numbers, beyond the float-safe range', async () => {
    const db = await openMigrated(adapter);
    await applyChanges(db, SHOP, [upsert('shop_sku', SKU, '9007199254740993', skuRow({ rack: 'big' }))]);
    await applyChanges(db, SHOP, [upsert('shop_sku', SKU, '9007199254740992', skuRow({ rack: 'smaller' }))]);
    await applyChanges(db, SHOP, [upsert('shop_sku', SKU, '10', skuRow({ rack: 'tiny' }))]);
    expect(await rack(db)).toBe('big');
  });

  it('DELETE removes the row and keeps a tombstone, so an older UPSERT cannot bring it back', async () => {
    const db = await openMigrated(adapter);
    await applyChanges(db, SHOP, [upsert('shop_sku', SKU, '3', skuRow())]);
    expect((await applyChanges(db, SHOP, [del('shop_sku', SKU, '6')])).deleted).toBe(1);
    expect(await rack(db)).toBeUndefined();
    expect((await applyChanges(db, SHOP, [upsert('shop_sku', SKU, '5', skuRow())])).stale).toBe(1);
    expect(await rack(db)).toBeUndefined();
    await applyChanges(db, SHOP, [upsert('shop_sku', SKU, '8', skuRow({ rack: 'back' }))]);
    expect(await rack(db)).toBe('back');
    expect(await db.query('SELECT * FROM feed_tombstone')).toEqual([]);
  });

  it('keeps two shops apart on one device, even with the same row id (collision)', async () => {
    const db = await openMigrated(adapter);
    await applyChanges(db, SHOP, [upsert('shop_sku', SKU, '5', skuRow({ rack: 'mine' }))]);
    await applyChanges(db, OTHER_SHOP, [upsert('shop_sku', SKU, '3', skuRow({ shop_id: OTHER_SHOP, rack: 'theirs' }))]);
    const racks = async () =>
      db.query('SELECT shop_id, rack, _version FROM shop_sku WHERE id = ? ORDER BY shop_id', [SKU]);
    expect(await racks()).toEqual([
      { shop_id: SHOP, rack: 'mine', _version: '5' },
      { shop_id: OTHER_SHOP, rack: 'theirs', _version: '3' }
    ]);
    // Versions are per shop: the other shop's lower version still applies to its own row only.
    expect(await getStoredVersion(db, OTHER_SHOP, 'shop_sku', SKU)).toBe('3');
    await applyChanges(db, OTHER_SHOP, [del('shop_sku', SKU, '4')]);
    expect(await racks()).toEqual([{ shop_id: SHOP, rack: 'mine', _version: '5' }]);
    // The tombstone is the other shop's: this shop's later change of the same id still applies.
    await applyChanges(db, SHOP, [upsert('shop_sku', SKU, '6', skuRow({ rack: 'moved' }))]);
    expect(await rack(db)).toBe('moved');
    expect(await getStoredVersion(db, OTHER_SHOP, 'shop_sku', SKU)).toBe('4');
    // A row that names another shop than the feed it came in is refused.
    const report = await applyChanges(db, SHOP, [
      upsert('shop_sku', uuid(77), '9', skuRow({ id: uuid(77), shop_id: OTHER_SHOP }))
    ]);
    expect(report.invalid).toEqual([{ entity: 'shop_sku', id: uuid(77) }]);
  });

  it('skips and reports unknown entities and malformed rows instead of throwing', async () => {
    const db = await openMigrated(adapter);
    const report = await applyChanges(db, SHOP, [
      upsert('stock_batch', uuid(9), '1', { qty: 1 }),
      upsert('shop_sku', SKU, '2', { ...skuRow(), units_per_pack: 'ten' }),
      upsert('shop', SHOP, '3', { id: SHOP, district_lgd_code: '512' }),
      upsert('membership', uuid(8), '4', { id: uuid(7), role: 'OWNER' }),
      upsert('pharmacist', uuid(6), '5', { id: uuid(6), shop_id: SHOP, full_name: 'ok' }),
      // Rows that name another shop are refused: one shop's feed never writes another shop's rows.
      upsert('pharmacist', uuid(5), '6', { id: uuid(5), shop_id: OTHER_SHOP, full_name: 'other' }),
      upsert('shop', OTHER_SHOP, '7', { id: OTHER_SHOP, name: 'Other' })
    ]);
    expect(report.unknown).toEqual([{ entity: 'stock_batch', id: uuid(9) }]);
    expect(report.invalid).toEqual([
      { entity: 'shop_sku', id: SKU },
      { entity: 'shop', id: SHOP },
      { entity: 'membership', id: uuid(8) },
      { entity: 'pharmacist', id: uuid(5) },
      { entity: 'shop', id: OTHER_SHOP }
    ]);
    expect(report.upserted).toBe(1);
    // A malformed row is not recorded, so a corrected one with the same version still applies.
    await applyChanges(db, SHOP, [upsert('shop_sku', SKU, '2', skuRow())]);
    expect(await rack(db)).toBe('A1');
  });

  it('replaces a device-only row (no version yet) with the feed row', async () => {
    const db = await openMigrated(adapter);
    await db.execute(
      `INSERT INTO shop_sku (id, shop_id, units_per_pack, base_unit, active, created_at, updated_at, _version, _local_state)
       VALUES (?, ?, 10, 'TAB', 1, 'x', 'x', NULL, 'PENDING')`,
      [SKU, SHOP]
    );
    await applyChanges(db, SHOP, [upsert('shop_sku', SKU, '1', skuRow({ rack: 'server' }))]);
    expect(await db.query('SELECT rack, _local_state FROM shop_sku')).toEqual([
      { rack: 'server', _local_state: 'SYNCED' }
    ]);
  });

  it('is atomic: one failing change rolls back the whole page', async () => {
    const db = await openMigrated(adapter);
    const other = uuid(2, '0190e000');
    await applyChanges(db, SHOP, [upsert('shop_sku', SKU, '1', skuRow({ rack: 'before' }))]);
    const page = [
      upsert('shop_sku', SKU, '2', skuRow({ rack: 'after' })),
      upsert('shop_sku', other, '3', skuRow({ id: other }))
    ];
    // A storage failure on the second row.
    let inserts = 0;
    const faulty = faultyDb(db, (sql) => sql.startsWith('INSERT INTO shop_sku') && ++inserts === 2);
    await expect(applyChanges(faulty, SHOP, page)).rejects.toThrow('injected failure');
    expect(await rack(db)).toBe('before');
    expect(await rack(db, other)).toBeUndefined();
    // A version that breaks the contract also aborts the page.
    await expect(
      applyChanges(db, SHOP, [page[0]!, upsert('shop_sku', other, '12345678901234567890', skuRow({ id: other }))])
    ).rejects.toBeInstanceOf(RangeError);
    expect(await rack(db)).toBe('before');
    // The same page applies cleanly afterwards.
    await applyChanges(db, SHOP, page);
    expect(await rack(db)).toBe('after');
  });
});
