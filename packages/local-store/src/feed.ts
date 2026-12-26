import { shopSkuFeedRowSchema, type SyncChange } from '@chemist/contracts';
import { latestPerEntity, shouldApply } from '@chemist/sync-core';
import { asText, bool, queryOne, type LocalDb, type SqlValue } from './db.js';
import { normalizeSearchText } from './normalize.js';

/**
 * Mirror of the server change feed (entities and device-visible columns as in the server's feed allow-lists).
 * Every mirrored row stores the feed version it came from; a DELETE leaves a tombstone with its version, so an
 * older UPSERT that arrives later is ignored.
 *
 * Everything is per shop: a pull page belongs to one shop, rows and tombstones are keyed by (shop_id, id), and a row
 * that names another shop is refused as invalid. Two shops on one device never touch each other's rows.
 */

type ColumnKind = 'text' | 'int' | 'bool';
type ColumnSpec = readonly (readonly [name: string, kind: ColumnKind])[];

/** Table name = entity name. Fixed list: entity names from the feed never reach SQL text unless listed here. */
const GENERIC_ENTITIES = {
  shop: [
    ['name', 'text'],
    ['status', 'text'],
    ['tier', 'text'],
    ['address_line', 'text'],
    ['pincode', 'text'],
    ['state_code', 'text'],
    ['district_lgd_code', 'int'],
    ['location_accuracy_m', 'int'],
    ['timezone', 'text'],
    ['gst_status', 'text'],
    ['gstin', 'text'],
    ['verified_at', 'text'],
    ['created_at', 'text']
  ],
  membership: [
    ['person_id', 'text'],
    ['role', 'text'],
    ['active', 'bool'],
    ['created_at', 'text']
  ],
  pharmacist: [
    ['full_name', 'text'],
    ['council_state', 'text'],
    ['registration_no', 'text'],
    ['membership_id', 'text'],
    ['active', 'bool'],
    ['verification_status', 'text'],
    ['verified_at', 'text'],
    ['created_at', 'text']
  ],
  drug_licence: [
    ['form', 'text'],
    ['licence_no', 'text'],
    ['issuing_state', 'text'],
    ['valid_from', 'text'],
    ['valid_to', 'text'],
    ['verification_status', 'text'],
    ['verified_at', 'text'],
    ['verified_via', 'text'],
    ['created_at', 'text']
  ]
} as const satisfies Record<string, ColumnSpec>;

type GenericEntity = keyof typeof GENERIC_ENTITIES;
export type MirroredEntity = GenericEntity | 'shop_sku';

export const MIRRORED_ENTITIES: readonly MirroredEntity[] = [
  'shop',
  'membership',
  'pharmacist',
  'drug_licence',
  'shop_sku'
];

function isGeneric(entity: string): entity is GenericEntity {
  return Object.hasOwn(GENERIC_ENTITIES, entity);
}

function isMirrored(entity: string): entity is MirroredEntity {
  return entity === 'shop_sku' || isGeneric(entity);
}

export interface ChangeRef {
  entity: string;
  id: string;
}

export interface ApplyReport {
  /** UPSERTs written. */
  upserted: number;
  /** DELETEs applied (row removed, tombstone kept). */
  deleted: number;
  /** Changes not newer than what the device has (replays, out-of-order writes). */
  stale: number;
  /** Entities this app version does not mirror; skipped, not an error (a newer server may send more). */
  unknown: ChangeRef[];
  /** UPSERTs whose data did not match the expected columns; skipped and not recorded, so a fixed row still applies. */
  invalid: ChangeRef[];
}

class InvalidRow extends Error {}

function convert(value: unknown, kind: ColumnKind): SqlValue {
  if (value === undefined || value === null) return null;
  switch (kind) {
    case 'text':
      if (typeof value === 'string') return value;
      break;
    case 'int':
      if (typeof value === 'number' && Number.isSafeInteger(value)) return value;
      break;
    case 'bool':
      if (typeof value === 'boolean') return bool(value);
      break;
  }
  throw new InvalidRow();
}

/** WHERE clause and parameters for one mirrored row of the shop (`shop` itself is keyed by its id). */
function rowKey(entity: MirroredEntity, shopId: string, id: string): [string, SqlValue[]] {
  return entity === 'shop' ? ['id = ? AND id = ?', [id, shopId]] : ['shop_id = ? AND id = ?', [shopId, id]];
}

async function storedVersion(
  tx: LocalDb,
  shopId: string,
  entity: MirroredEntity,
  id: string
): Promise<string | undefined> {
  const [where, params] = rowKey(entity, shopId, id);
  const row = await queryOne(tx, `SELECT _version FROM ${entity} WHERE ${where}`, params);
  if (row) {
    const version = asText(row._version);
    // A row with no version exists only on this device (optimistic write): any feed version replaces it.
    if (version !== null) return version;
  }
  const tomb = await queryOne(tx, 'SELECT version FROM feed_tombstone WHERE shop_id = ? AND entity = ? AND id = ?', [
    shopId,
    entity,
    id
  ]);
  return asText(tomb?.version) ?? undefined;
}

async function upsertGeneric(
  tx: LocalDb,
  shopId: string,
  entity: GenericEntity,
  id: string,
  version: string,
  data: Record<string, unknown>
): Promise<void> {
  const spec: ColumnSpec = GENERIC_ENTITIES[entity];
  if (data.id !== undefined && data.id !== id) throw new InvalidRow();
  if (entity === 'shop') {
    if (id !== shopId) throw new InvalidRow();
  } else if (data.shop_id !== shopId) {
    throw new InvalidRow();
  }
  const values = spec.map(([name, kind]) => convert(data[name], kind));
  const names = spec.map(([name]) => name);
  const placeholders = names.map(() => '?').join(', ');
  const updates = [...names, '_version'].map((name) => `${name} = excluded.${name}`).join(', ');
  if (entity === 'shop') {
    await tx.execute(
      `INSERT INTO shop (id, ${names.join(', ')}, _version) VALUES (?, ${placeholders}, ?)
       ON CONFLICT (id) DO UPDATE SET ${updates}`,
      [id, ...values, version]
    );
    return;
  }
  await tx.execute(
    `INSERT INTO ${entity} (shop_id, id, ${names.join(', ')}, _version) VALUES (?, ?, ${placeholders}, ?)
     ON CONFLICT (shop_id, id) DO UPDATE SET ${updates}`,
    [shopId, id, ...values, version]
  );
}

async function upsertShopSku(
  tx: LocalDb,
  shopId: string,
  id: string,
  version: string,
  data: Record<string, unknown>
): Promise<void> {
  const parsed = shopSkuFeedRowSchema.safeParse(data);
  if (!parsed.success || parsed.data.id !== id || parsed.data.shop_id !== shopId) throw new InvalidRow();
  const row = parsed.data;
  await tx.execute(
    `INSERT INTO shop_sku (id, shop_id, brand_product_id, local_name, local_manufacturer, local_pack_label,
       units_per_pack, base_unit, rack, reorder_level_base, active, created_at, updated_at, _version, _local_state,
       _norm_name)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'SYNCED', ?)
     ON CONFLICT (shop_id, id) DO UPDATE SET brand_product_id = excluded.brand_product_id,
       local_name = excluded.local_name, local_manufacturer = excluded.local_manufacturer,
       local_pack_label = excluded.local_pack_label, units_per_pack = excluded.units_per_pack,
       base_unit = excluded.base_unit, rack = excluded.rack, reorder_level_base = excluded.reorder_level_base,
       active = excluded.active, created_at = excluded.created_at, updated_at = excluded.updated_at,
       _version = excluded._version, _local_state = 'SYNCED', _norm_name = excluded._norm_name`,
    [
      id,
      row.shop_id,
      row.brand_product_id,
      row.local_name,
      row.local_manufacturer,
      row.local_pack_label,
      row.units_per_pack,
      row.base_unit,
      row.rack,
      row.reorder_level_base,
      bool(row.active),
      row.created_at,
      row.updated_at,
      version,
      normalizeSearchText(row.local_name ?? '')
    ]
  );
}

/** Apply one change of `shopId`'s feed inside an open transaction. */
async function applyOne(tx: LocalDb, shopId: string, change: SyncChange, report: ApplyReport): Promise<void> {
  const entity: string = change.entity;
  if (!isMirrored(entity)) {
    report.unknown.push({ entity, id: change.id });
    return;
  }
  if (entity === 'shop' && change.id !== shopId) {
    // Another shop's own row in this shop's feed: never stored.
    report.invalid.push({ entity, id: change.id });
    return;
  }
  // Throws RangeError for a malformed version: the page breaks the contract, so the whole batch rolls back.
  if (!shouldApply(await storedVersion(tx, shopId, entity, change.id), change.version)) {
    report.stale += 1;
    return;
  }
  if (change.op === 'DELETE') {
    const [where, params] = rowKey(entity, shopId, change.id);
    await tx.execute(`DELETE FROM ${entity} WHERE ${where}`, params);
    await tx.execute(
      `INSERT INTO feed_tombstone (shop_id, entity, id, version) VALUES (?, ?, ?, ?)
       ON CONFLICT (shop_id, entity, id) DO UPDATE SET version = excluded.version`,
      [shopId, entity, change.id, change.version]
    );
    report.deleted += 1;
    return;
  }
  const data = change.data;
  try {
    if (data === null || typeof data !== 'object') throw new InvalidRow();
    if (entity === 'shop_sku') await upsertShopSku(tx, shopId, change.id, change.version, data);
    else await upsertGeneric(tx, shopId, entity, change.id, change.version, data);
  } catch (error) {
    if (!(error instanceof InvalidRow)) throw error;
    report.invalid.push({ entity, id: change.id });
    return;
  }
  await tx.execute('DELETE FROM feed_tombstone WHERE shop_id = ? AND entity = ? AND id = ?', [
    shopId,
    entity,
    change.id
  ]);
  report.upserted += 1;
}

/**
 * Apply one pull page of `shopId`'s feed in a single transaction (the sync-core engine contract): newest change per
 * row first (`latestPerEntity`), then each only if its version is newer than the stored one (`shouldApply`).
 * Idempotent: applying the same page twice changes nothing the second time. Any error rolls back the whole page.
 */
export async function applyChanges(db: LocalDb, shopId: string, changes: readonly SyncChange[]): Promise<ApplyReport> {
  const report: ApplyReport = { upserted: 0, deleted: 0, stale: 0, unknown: [], invalid: [] };
  if (changes.length === 0) return report;
  return db.transaction(async (tx) => {
    for (const change of latestPerEntity(changes)) await applyOne(tx, shopId, change, report);
    return report;
  });
}

/** Read the stored version of a mirrored row of the shop (or its tombstone); undefined if never seen. */
export async function getStoredVersion(
  db: LocalDb,
  shopId: string,
  entity: MirroredEntity,
  id: string
): Promise<string | undefined> {
  return storedVersion(db, shopId, entity, id);
}
