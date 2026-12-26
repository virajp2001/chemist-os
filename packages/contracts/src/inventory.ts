import { z } from 'zod';
import { plainText } from './text.js';
import { baseUnitSchema, scheduleClassSchema } from './catalog.js';

/**
 * Shop inventory (R1, architecture §B.5). A shop SKU is either linked to a master brand pack, or a
 * shop-local item that is blocked from sale until our catalogue team links it to a classified brand pack
 * (fail closed). Writes arrive as offline sync commands; ids are generated on the device.
 */

/** Largest base-unit count we accept for a reorder level (a sanity cap, not a business rule). */
const reorderLevelBase = z.number().int().min(0).max(10_000_000);
const rack = plainText(40);

// ── Sync command payloads ─────────────────────────────────────────────────

/** `inventory.addSku`: add a master brand pack to the shop. */
export const addSkuCommandSchema = z.object({
  skuId: z.uuid(),
  brandProductId: z.uuid(),
  rack: rack.optional(),
  reorderLevelBase: reorderLevelBase.optional()
});
export type AddSkuCommand = z.infer<typeof addSkuCommandSchema>;

/** `inventory.addLocalItem`: an item not found in the master. Blocked from sale until linked. */
export const addLocalItemCommandSchema = z.object({
  skuId: z.uuid(),
  name: plainText(200),
  manufacturer: plainText(200).optional(),
  /** What the pack says, e.g. "10 tablets" or "100 ml". */
  packLabel: plainText(80).optional(),
  unitsPerPack: z.number().int().min(1).max(100_000),
  baseUnit: baseUnitSchema,
  /** Salt / composition as printed, free text; helps the catalogue team classify it. */
  composition: plainText(400).optional(),
  gtin: z
    .string()
    .regex(/^\d{8,14}$/)
    .optional(),
  rack: rack.optional(),
  reorderLevelBase: reorderLevelBase.optional()
});
export type AddLocalItemCommand = z.infer<typeof addLocalItemCommandSchema>;

/** `inventory.updateSku`: rack, reorder level, or (owner / pharmacist only) deactivate / reactivate. */
export const updateSkuCommandSchema = z
  .object({
    skuId: z.uuid(),
    rack: rack.nullable().optional(),
    reorderLevelBase: reorderLevelBase.optional(),
    active: z.boolean().optional()
  })
  .refine(
    (b) => b.rack !== undefined || b.reorderLevelBase !== undefined || b.active !== undefined,
    'nothing to update'
  );
export type UpdateSkuCommand = z.infer<typeof updateSkuCommandSchema>;

/** Result of `inventory.addSku` when the shop already had this brand pack: use `skuId` from now on. */
export const addSkuResultSchema = z.object({ skuId: z.uuid(), merged: z.boolean() });

// ── Device-visible shop SKU (sync feed entity `shop_sku`) ────────────────

export const shopSkuFeedRowSchema = z.object({
  shop_id: z.uuid(),
  id: z.uuid(),
  brand_product_id: z.uuid().nullable(),
  local_name: z.string().nullable(),
  local_manufacturer: z.string().nullable(),
  local_pack_label: z.string().nullable(),
  units_per_pack: z.number().int(),
  base_unit: baseUnitSchema,
  rack: z.string().nullable(),
  reorder_level_base: z.number().int(),
  active: z.boolean(),
  created_at: z.string(),
  updated_at: z.string()
});
export type ShopSkuFeedRow = z.infer<typeof shopSkuFeedRowSchema>;

// ── Offline catalogue cache ────────────────────────────────────────────────

export const OFFLINE_CATALOG_LIMITS = {
  defaultLimit: 1000,
  maxLimit: 1000,
  /** Pages per person per minute, and per IST day (a full refresh of a 50k-pack catalogue is 50 pages). */
  pagesPerMinute: 120,
  pagesPerDay: 1500
} as const;

/**
 * Only a registered sync device may download the catalogue: `deviceId` must be the device this login is bound to,
 * known (not removed) in a shop where the member may sync. A device is registered by its first sync push or pull.
 */
export const offlineCatalogQuerySchema = z.object({
  deviceId: z.uuid(),
  /** Omit for the first page; then send `next` from the previous page. */
  after: z.uuid().optional(),
  limit: z.coerce
    .number()
    .int()
    .min(1)
    .max(OFFLINE_CATALOG_LIMITS.maxLimit)
    .default(OFFLINE_CATALOG_LIMITS.defaultLimit)
});

export const offlineCatalogItemSchema = z.object({
  id: z.uuid(),
  brandName: z.string(),
  manufacturer: z.string(),
  packType: z.string(),
  unitsPerPack: z.number().int(),
  baseUnit: baseUnitSchema,
  divisible: z.boolean(),
  gtins: z.array(z.string()),
  genericProductId: z.uuid().nullable(),
  compositionKey: z.string().nullable(),
  /** Classes in force today. Empty or partial classification is reported as ['UNCLASSIFIED']: fail closed. */
  classes: z.array(z.union([scheduleClassSchema, z.literal('UNCLASSIFIED')])),
  status: z.string()
});
export type OfflineCatalogItem = z.infer<typeof offlineCatalogItemSchema>;

export const offlineCatalogPageSchema = z.object({
  items: z.array(offlineCatalogItemSchema),
  /** Pass as `after` for the next page; null when this was the last page. */
  next: z.uuid().nullable(),
  /**
   * Changes whenever packs or approved classifications change, or a dated classification starts or ends. It does
   * NOT change at midnight by itself, so an unchanged catalogue is not downloaded again. A device keeps one download
   * under one version and starts over when it changes.
   */
  catalogVersion: z.string(),
  /** Date (shop-independent, Asia/Kolkata) the classes were resolved for: the server's today. */
  classesAsOf: z.iso.date(),
  /**
   * The first day on which some approved classification starts or ends after `classesAsOf` (classes may differ
   * from that day on), or null when none is scheduled. A device treats its classes as stale from this day on.
   */
  classesValidUntil: z.iso.date().nullable()
});
export type OfflineCatalogPage = z.infer<typeof offlineCatalogPageSchema>;

// ── Curation queue (Console) ───────────────────────────────────────────────

export const curationStateSchema = z.enum(['PROPOSED', 'LINK_PROPOSED', 'LINKED', 'REJECTED']);
export type CurationState = z.infer<typeof curationStateSchema>;

export const curationQueueQuerySchema = z.object({
  state: curationStateSchema.optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
  /** Keyset pagination: the id of the last item of the previous page. */
  after: z.uuid().optional()
});

export const curationItemSchema = z.object({
  id: z.uuid(),
  shopId: z.uuid(),
  shopSkuId: z.uuid(),
  proposedName: z.string(),
  proposedManufacturer: z.string().nullable(),
  proposedPackLabel: z.string().nullable(),
  proposedComposition: z.string().nullable(),
  gtin: z.string().nullable(),
  unitsPerPack: z.number().int(),
  baseUnit: baseUnitSchema,
  state: curationStateSchema,
  linkBrandProductId: z.uuid().nullable(),
  linkProposedBy: z.uuid().nullable(),
  decidedBy: z.uuid().nullable(),
  rejectReason: z.string().nullable(),
  createdAt: z.iso.datetime()
});
export type CurationItem = z.infer<typeof curationItemSchema>;

export const proposeLinkBodySchema = z.object({ brandProductId: z.uuid() });
export const curationRejectBodySchema = z.object({
  reason: z.enum(['NOT_A_MEDICINE', 'DUPLICATE', 'INSUFFICIENT_DETAIL', 'OTHER']),
  note: plainText(500).optional()
});
