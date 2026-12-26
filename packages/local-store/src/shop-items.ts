import {
  addLocalItemCommandSchema,
  addSkuCommandSchema,
  updateSkuCommandSchema,
  type AddLocalItemCommand,
  type AddSkuCommand,
  type OfflineCatalogItem,
  type SyncOp,
  type UpdateSkuCommand
} from '@chemist/contracts';
import type { HlcClock } from '@chemist/sync-core';
import { getCatalogPack, getClassesFreshness, rowToCatalogItem } from './catalog.js';
import { asBool, asInt, asText, bool, queryOne, type LocalDb, type SqlRow, type SqlValue } from './db.js';
import { LocalStoreError } from './errors.js';
import { normalizeSearchText } from './normalize.js';
import { enqueueInTransaction } from './sync-stores.js';

/**
 * Shop items (shop SKUs) on the device: the feed mirror of `shop_sku` joined with the offline catalogue, plus
 * helpers that change an item optimistically and enqueue the matching sync command in the SAME transaction (the
 * row and its op are saved together or not at all).
 */

export interface ShopItemsContext {
  db: LocalDb;
  clock: HlcClock;
  shopId: string;
  /** Injected for tests. Default `new Date()`. */
  now?: () => Date;
  /** Id for new SKUs. Default `crypto.randomUUID()`. */
  newId?: () => string;
}

/** Why an item cannot be sold yet. Fail closed: anything not positively classified is blocked. */
export type BlockedReason =
  /** A shop-local item our catalogue team has not linked to a classified brand pack yet. */
  | 'LOCAL_UNLINKED'
  /** The brand pack is not in the offline catalogue cache (not refreshed yet, or no longer active). */
  | 'NOT_IN_CATALOG'
  /** The brand pack has no complete classification. */
  | 'UNCLASSIFIED'
  /**
   * The cached classes may be out of date (a dated classification change is due, or the catalogue has not been
   * refreshed for 7 days) and this pack needs a prescription (H, H1, X or NDPS): refresh the catalogue first.
   */
  | 'STALE_CLASSES';

/** Classes that need a prescription: with stale classes these items are blocked until the catalogue is refreshed. */
const RX_CLASSES: ReadonlySet<string> = new Set(['H', 'H1', 'X', 'NDPS']);

/** Shared by the read helpers: whether the cached classes are stale right now. */
export interface ItemReadOptions {
  /** Clock for the staleness check. Default `new Date()`. */
  now?: () => Date;
}

export type ItemSyncState = 'PENDING' | 'SYNCED' | 'REJECTED';

export interface ShopItem {
  id: string;
  shopId: string;
  brandProductId: string | null;
  /** True for a shop-local item (no brand pack). */
  local: boolean;
  name: string;
  manufacturer: string | null;
  packLabel: string | null;
  compositionKey: string | null;
  unitsPerPack: number;
  baseUnit: string;
  rack: string | null;
  reorderLevelBase: number;
  active: boolean;
  classes: OfflineCatalogItem['classes'];
  blocked: boolean;
  blockedReason: BlockedReason | null;
  /** PENDING: changed on this device and not confirmed by the feed yet; REJECTED: the server refused to add it. */
  syncState: ItemSyncState;
}

export interface AddItemResult {
  /** The id to use from now on: the new one, or the existing item's id when this was a duplicate. */
  skuId: string;
  /** True when the shop already had this item on the device; nothing was written or enqueued. */
  merged: boolean;
  op: SyncOp | null;
}

const ITEM_SELECT = `
  SELECT s.id, s.shop_id, s.brand_product_id, s.local_name, s.local_manufacturer, s.local_pack_label,
    s.units_per_pack, s.base_unit, s.rack, s.reorder_level_base, s.active, s._local_state,
    c.id AS c_id, c.brand_name AS c_brand_name, c.manufacturer AS c_manufacturer, c.pack_type AS c_pack_type,
    c.units_per_pack AS c_units_per_pack, c.base_unit AS c_base_unit, c.divisible AS c_divisible,
    c.gtins AS c_gtins, c.generic_product_id AS c_generic_product_id, c.composition_key AS c_composition_key,
    c.classes AS c_classes, c.status AS c_status,
    coalesce(c.brand_name, s.local_name, '') AS sort_name,
    CASE WHEN s.brand_product_id IS NULL THEN s._norm_name ELSE coalesce(c.norm_name, s._norm_name) END AS key_name,
    coalesce(c.norm_comp, '') AS key_comp
  FROM shop_sku s LEFT JOIN catalog_pack c ON c.id = s.brand_product_id`;

function catalogPart(row: SqlRow): OfflineCatalogItem | null {
  if (row.c_id === null || row.c_id === undefined) return null;
  return rowToCatalogItem({
    id: row.c_id,
    brand_name: row.c_brand_name ?? null,
    manufacturer: row.c_manufacturer ?? null,
    pack_type: row.c_pack_type ?? null,
    units_per_pack: row.c_units_per_pack ?? null,
    base_unit: row.c_base_unit ?? null,
    divisible: row.c_divisible ?? null,
    gtins: row.c_gtins ?? null,
    generic_product_id: row.c_generic_product_id ?? null,
    composition_key: row.c_composition_key ?? null,
    classes: row.c_classes ?? null,
    status: row.c_status ?? null
  });
}

function rowToItem(row: SqlRow, classesStale: boolean): ShopItem {
  const brandProductId = asText(row.brand_product_id);
  const pack = catalogPart(row);
  let blockedReason: BlockedReason | null = null;
  if (brandProductId === null) blockedReason = 'LOCAL_UNLINKED';
  else if (!pack) blockedReason = 'NOT_IN_CATALOG';
  else if (pack.classes.includes('UNCLASSIFIED')) blockedReason = 'UNCLASSIFIED';
  else if (classesStale && pack.classes.some((c) => RX_CLASSES.has(c))) blockedReason = 'STALE_CLASSES';
  const state = asText(row._local_state);
  return {
    id: asText(row.id) ?? '',
    shopId: asText(row.shop_id) ?? '',
    brandProductId,
    local: brandProductId === null,
    name: pack?.brandName ?? asText(row.local_name) ?? '',
    manufacturer: pack ? pack.manufacturer : asText(row.local_manufacturer),
    packLabel: pack ? pack.packType : asText(row.local_pack_label),
    compositionKey: pack?.compositionKey ?? null,
    unitsPerPack: asInt(row.units_per_pack),
    baseUnit: asText(row.base_unit) ?? '',
    rack: asText(row.rack),
    reorderLevelBase: asInt(row.reorder_level_base),
    active: asBool(row.active),
    classes: pack && brandProductId !== null ? pack.classes : ['UNCLASSIFIED'],
    blocked: blockedReason !== null,
    blockedReason,
    syncState: state === 'PENDING' || state === 'REJECTED' ? state : 'SYNCED'
  };
}

async function isStale(db: LocalDb, options: ItemReadOptions): Promise<boolean> {
  return (await getClassesFreshness(db, options.now?.() ?? new Date())).stale;
}

export interface ListShopSkusOptions extends ItemReadOptions {
  includeInactive?: boolean;
  /** Default 500, at most 5000. */
  limit?: number;
  offset?: number;
}

function clampLimit(value: number | undefined, fallback: number, max: number): number {
  return Math.min(Math.max(Math.trunc(value ?? fallback), 1), max);
}

/** The shop's items, sorted by name, with brand details from the catalogue cache. */
export async function listShopSkus(
  db: LocalDb,
  shopId: string,
  options: ListShopSkusOptions = {}
): Promise<ShopItem[]> {
  const rows = await db.query(
    `${ITEM_SELECT} WHERE s.shop_id = ? ${options.includeInactive ? '' : 'AND s.active = 1'}
     ORDER BY sort_name COLLATE NOCASE, s.id LIMIT ? OFFSET ?`,
    [shopId, clampLimit(options.limit, 500, 5000), Math.max(Math.trunc(options.offset ?? 0), 0)]
  );
  const stale = await isStale(db, options);
  return rows.map((row) => rowToItem(row, stale));
}

export async function getShopSku(
  db: LocalDb,
  shopId: string,
  id: string,
  options: ItemReadOptions = {}
): Promise<ShopItem | undefined> {
  const row = await queryOne(db, `${ITEM_SELECT} WHERE s.shop_id = ? AND s.id = ?`, [shopId, id]);
  return row ? rowToItem(row, await isStale(db, options)) : undefined;
}

export interface SearchShopSkusOptions extends ItemReadOptions {
  includeInactive?: boolean;
  /** Default 50, at most 500. */
  limit?: number;
}

/** Search the shop's items: name prefix first, then name contains, then composition contains. */
export async function searchShopSkus(
  db: LocalDb,
  shopId: string,
  q: string,
  options: SearchShopSkusOptions = {}
): Promise<ShopItem[]> {
  const needle = normalizeSearchText(q);
  if (needle.length === 0) return [];
  const rows = await db.query(
    `SELECT * FROM (
       SELECT i.*, CASE
         WHEN instr(i.key_name, ?) = 1 THEN 0
         WHEN instr(i.key_name, ?) > 0 THEN 1
         WHEN instr(i.key_comp, ?) > 0 THEN 2
       END AS rnk
       FROM (${ITEM_SELECT} WHERE s.shop_id = ? ${options.includeInactive ? '' : 'AND s.active = 1'}) i
     ) WHERE rnk IS NOT NULL
     ORDER BY rnk, sort_name COLLATE NOCASE, id LIMIT ?`,
    [needle, needle, needle, shopId, clampLimit(options.limit, 50, 500)]
  );
  const stale = await isStale(db, options);
  return rows.map((row) => rowToItem(row, stale));
}

// ── Writes ───────────────────────────────────────────────────────────────

function defaultNewId(): string {
  return globalThis.crypto.randomUUID();
}

function parseInput<T>(
  schema: { safeParse(input: unknown): { success: true; data: T } | { success: false } },
  input: unknown
): T {
  const parsed = schema.safeParse(input);
  if (!parsed.success) throw new LocalStoreError('INVALID_INPUT', 'input does not match the sync command contract');
  return parsed.data;
}

async function assertNewId(tx: LocalDb, shopId: string, id: string): Promise<void> {
  if (await queryOne(tx, 'SELECT 1 AS x FROM shop_sku WHERE shop_id = ? AND id = ?', [shopId, id])) {
    throw new LocalStoreError('INVALID_INPUT', 'this SKU id is already used on the device');
  }
}

async function insertLocalRow(tx: LocalDb, values: Record<string, SqlValue>): Promise<void> {
  const names = Object.keys(values);
  await tx.execute(
    `INSERT INTO shop_sku (${names.join(', ')}, _version, _local_state) VALUES (${names.map(() => '?').join(', ')}, NULL, 'PENDING')`,
    names.map((name) => values[name] ?? null)
  );
}

export type AddSkuInput = Omit<AddSkuCommand, 'skuId'> & { skuId?: string };

/**
 * Add a master brand pack to the shop. If the shop already has an active item for that brand on the device, return
 * it (`merged: true`) without enqueueing anything, as the server would.
 */
export async function addSku(ctx: ShopItemsContext, input: AddSkuInput): Promise<AddItemResult> {
  const command = parseInput<AddSkuCommand>(addSkuCommandSchema, {
    ...input,
    skuId: input.skuId ?? (ctx.newId ?? defaultNewId)()
  });
  const now = (ctx.now?.() ?? new Date()).toISOString();
  return ctx.db.transaction(async (tx) => {
    // Refused adds (REJECTED) are not items: never merge onto one.
    const existing = await queryOne(
      tx,
      `SELECT id FROM shop_sku WHERE shop_id = ? AND brand_product_id = ? AND active = 1 AND _local_state <> 'REJECTED'
       ORDER BY created_at, id LIMIT 1`,
      [ctx.shopId, command.brandProductId]
    );
    const existingId = asText(existing?.id);
    if (existingId !== null) return { skuId: existingId, merged: true, op: null };

    const pack = await getCatalogPack(tx, command.brandProductId);
    if (!pack) throw new LocalStoreError('NOT_IN_CATALOG', 'brand pack is not in the offline catalogue');
    await assertNewId(tx, ctx.shopId, command.skuId);
    await insertLocalRow(tx, {
      id: command.skuId,
      shop_id: ctx.shopId,
      brand_product_id: command.brandProductId,
      units_per_pack: pack.unitsPerPack,
      base_unit: pack.baseUnit,
      rack: command.rack ?? null,
      reorder_level_base: command.reorderLevelBase ?? 0,
      active: bool(true),
      created_at: now,
      updated_at: now,
      _norm_name: ''
    });
    const op = await enqueueInTransaction(tx, ctx.clock, 'inventory.addSku', command);
    return { skuId: command.skuId, merged: false, op };
  });
}

export type AddLocalItemInput = Omit<AddLocalItemCommand, 'skuId'> & { skuId?: string };

/**
 * Add an item that is not in the master catalogue. It stays blocked from sale until our catalogue team links it.
 * A duplicate (same name case-insensitive AND same pack, among the shop's active local items) returns the existing
 * item, merged, as the server does: "Benadryl" 100 ML and 50 ML are two items.
 */
export async function addLocalItem(ctx: ShopItemsContext, input: AddLocalItemInput): Promise<AddItemResult> {
  const command = parseInput<AddLocalItemCommand>(addLocalItemCommandSchema, {
    ...input,
    skuId: input.skuId ?? (ctx.newId ?? defaultNewId)()
  });
  const now = (ctx.now?.() ?? new Date()).toISOString();
  // Spacing folded as on the server, so "Gripe  Water" and "Gripe Water" are one item on both sides.
  const name = command.name.replace(/\s+/g, ' ');
  return ctx.db.transaction(async (tx) => {
    const existing = await queryOne(
      tx,
      `SELECT id FROM shop_sku WHERE shop_id = ? AND brand_product_id IS NULL AND active = 1
         AND _local_state <> 'REJECTED' AND lower(local_name) = lower(?) AND units_per_pack = ? AND base_unit = ?
       ORDER BY created_at, id LIMIT 1`,
      [ctx.shopId, name, command.unitsPerPack, command.baseUnit]
    );
    const existingId = asText(existing?.id);
    if (existingId !== null) return { skuId: existingId, merged: true, op: null };

    await assertNewId(tx, ctx.shopId, command.skuId);
    await insertLocalRow(tx, {
      id: command.skuId,
      shop_id: ctx.shopId,
      brand_product_id: null,
      local_name: name,
      local_manufacturer: command.manufacturer ?? null,
      local_pack_label: command.packLabel ?? null,
      units_per_pack: command.unitsPerPack,
      base_unit: command.baseUnit,
      rack: command.rack ?? null,
      reorder_level_base: command.reorderLevelBase ?? 0,
      active: bool(true),
      created_at: now,
      updated_at: now,
      _norm_name: normalizeSearchText(name)
    });
    const op = await enqueueInTransaction(tx, ctx.clock, 'inventory.addLocalItem', command);
    return { skuId: command.skuId, merged: false, op };
  });
}

/**
 * Change rack, reorder level or the active flag. A device id the server merged into another SKU is followed to the
 * server's id. Throws `NOT_FOUND` for an item not on the device, or one the server refused to add.
 */
export async function updateSku(ctx: ShopItemsContext, input: UpdateSkuCommand): Promise<SyncOp> {
  const parsed = parseInput<UpdateSkuCommand>(updateSkuCommandSchema, input);
  const now = (ctx.now?.() ?? new Date()).toISOString();
  return ctx.db.transaction(async (tx) => {
    const skuId = await resolveSkuId(tx, ctx.shopId, parsed.skuId);
    const command: UpdateSkuCommand = { ...parsed, skuId };
    const row = await queryOne(tx, 'SELECT _local_state FROM shop_sku WHERE shop_id = ? AND id = ?', [
      ctx.shopId,
      skuId
    ]);
    if (!row || asText(row._local_state) === 'REJECTED') {
      throw new LocalStoreError('NOT_FOUND', 'item is not on this device');
    }
    const sets: string[] = ['updated_at = ?', "_local_state = 'PENDING'"];
    const params: SqlValue[] = [now];
    if (command.rack !== undefined) {
      sets.push('rack = ?');
      params.push(command.rack);
    }
    if (command.reorderLevelBase !== undefined) {
      sets.push('reorder_level_base = ?');
      params.push(command.reorderLevelBase);
    }
    if (command.active !== undefined) {
      sets.push('active = ?');
      params.push(bool(command.active));
    }
    await tx.execute(`UPDATE shop_sku SET ${sets.join(', ')} WHERE shop_id = ? AND id = ?`, [
      ...params,
      ctx.shopId,
      skuId
    ]);
    return enqueueInTransaction(tx, ctx.clock, 'inventory.updateSku', command);
  });
}

/** Follow the shop's merge aliases: a device-made SKU id the server merged into another returns the server's id. */
export async function resolveSkuId(db: LocalDb, shopId: string, id: string): Promise<string> {
  let current = id;
  // Aliases never chain in practice; the bound only protects against a corrupt table.
  for (let hops = 0; hops < 8; hops += 1) {
    const row = await queryOne(db, 'SELECT server_id FROM sku_alias WHERE shop_id = ? AND local_id = ?', [
      shopId,
      current
    ]);
    const next = asText(row?.server_id);
    if (next === null || next === current) return current;
    current = next;
  }
  return current;
}
