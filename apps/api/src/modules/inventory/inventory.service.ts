import { type AddLocalItemCommand, type AddSkuCommand, ErrorCode, type UpdateSkuCommand } from '@chemist/contracts';
import { newId } from '@chemist/domain';
import { appendAudit } from '../../db/audit.js';
import { type Tx } from '../../db/client.js';
import { hasSqlState } from '../../shared/db-errors.js';
import { AppError, conflict, forbidden, notFound } from '../../shared/errors.js';
import { type ShopAccess } from '../identity/auth.guard.js';
import { can } from '../identity/permissions.js';

/** Who is running a command: the member (resolved on the server) and the person behind it. */
export interface InventoryActor {
  access: ShopAccess;
  personId: string;
}

/** `merged`: the shop already had this item; the device must use `skuId` from now on instead of its own id. */
export type SkuResult = { skuId: string; merged: boolean };

/** Same local item whatever the spacing: "Dolo  650 " and "Dolo 650" fold together (case is folded by the database). */
export const normaliseLocalName = (name: string): string => name.trim().replace(/\s+/g, ' ');

/** Deactivating or reactivating an item changes what can be sold: owner (shop.manage) or the verified pharmacist. */
export const canChangeActive = (access: ShopAccess): boolean => can(access.role, 'shop.manage') || access.isPharmacist;

/**
 * Find a shop item by the id a device sent. THE rule for every command that names a shop item (the inventory
 * commands now; purchases, stock, billing and returns from R1-S2 on): resolve the id with this function, never with
 * a direct lookup, and use the returned row's `id` from then on.
 *
 * Why: when an add merges onto an item the shop already had, the device only learns the real id from the push
 * result, so later ops in the SAME push batch (and ops queued by an app that has not handled the result yet) still
 * carry the device's own id. The merge writes that id to `inventory.sku_alias` in the same transaction, and this
 * resolves it. One hop: an alias always points at a real item, and a real item's id is never an alias.
 * Unknown ids and other shops' ids (hidden by row-level security) both give null.
 */
export async function findShopSku(tx: Tx, shopId: string, id: string) {
  const direct = await tx.shopSku.findUnique({ where: { shopId_id: { shopId, id } } });
  if (direct) return direct;
  const alias = await tx.skuAlias.findUnique({
    where: { shopId_aliasId: { shopId, aliasId: id } },
    select: { sku: true }
  });
  return alias?.sku ?? null;
}

/**
 * Limits on local items (they become work for the catalogue team). Beyond them `inventory.addLocalItem` is refused
 * with RATE_LIMITED; the item then stays a blocked, device-only item.
 */
export const LOCAL_ITEM_LIMITS = {
  /** Open (PROPOSED) curation items per shop. */
  openProposalsPerShop: 200,
  /** New local items per shop per IST day. */
  newPerShopPerDay: 100
} as const;

const idReused = () => conflict('This item id is already used for a different item');
const lostRace = () => conflict('This item could not be added right now; sync again');

/**
 * Shop items (architecture §B.5), changed only through offline sync commands. Every function runs inside the
 * shop transaction that also records the op, so an item, its curation proposal and its audit entry commit together.
 *
 * Two devices adding the same medicine offline is normal, so an add that finds an active item for the same brand
 * (or the same local name) returns that item with `merged: true` instead of failing. The partial unique indexes
 * make sure a race between two pushes still ends with one active row.
 */
export function createInventoryService() {
  /**
   * The add merged onto `skuId`: remember the device's id as an alias of it (same transaction), so later ops that
   * still carry the device's id resolve to the item. If a concurrent push already aliased the same device id, its
   * answer stands.
   */
  async function merged(tx: Tx, shopId: string, aliasId: string, skuId: string): Promise<SkuResult> {
    await tx.skuAlias.createMany({ data: [{ shopId, aliasId, skuId }], skipDuplicates: true });
    const alias = await tx.skuAlias.findUnique({
      where: { shopId_aliasId: { shopId, aliasId } },
      select: { skuId: true }
    });
    return { skuId: alias?.skuId ?? skuId, merged: true };
  }

  const activeForBrand = (tx: Tx, shopId: string, brandProductId: string, exceptId?: string) =>
    tx.shopSku.findFirst({
      where: { shopId, brandProductId, active: true, ...(exceptId ? { id: { not: exceptId } } : {}) },
      select: { id: true }
    });

  /**
   * Active item with this local name (case-insensitive) AND the same pack, as the unique index; linked items first.
   * A different pack size is a different item ("Benadryl" 100 ML is not "Benadryl" 50 ML).
   */
  async function activeForLocalName(
    tx: Tx,
    shopId: string,
    name: string,
    pack: { unitsPerPack: number; baseUnit: string },
    opts: { unlinkedOnly?: boolean; exceptId?: string } = {}
  ) {
    const rows = await tx.$queryRaw<{ id: string }[]>`
      SELECT id::text AS id FROM inventory.shop_sku
      WHERE shop_id = ${shopId}::uuid AND active AND lower(local_name) = lower(${name})
        AND units_per_pack = ${pack.unitsPerPack} AND base_unit::text = ${pack.baseUnit}
        AND (${opts.unlinkedOnly ?? false} = false OR brand_product_id IS NULL)
        AND (${opts.exceptId ?? null}::uuid IS NULL OR id <> ${opts.exceptId ?? null}::uuid)
      ORDER BY (brand_product_id IS NULL), created_at, id
      LIMIT 1`;
    return rows[0] ?? null;
  }

  /**
   * Refuse a new local item beyond the shop's limits (open proposals, new items today in IST). Serialised per shop
   * with a transaction lock, so concurrent pushes cannot both slip under a limit.
   */
  async function assertLocalItemQuota(tx: Tx, shopId: string) {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended('inventory.local_item:' || ${shopId}::text, 0))`;
    const [counts] = await tx.$queryRaw<{ open: number; today: number }[]>`
      SELECT
        count(*) FILTER (WHERE state = 'PROPOSED')::int AS open,
        count(*) FILTER (
          WHERE created_at >= (date_trunc('day', now() AT TIME ZONE 'Asia/Kolkata') AT TIME ZONE 'Asia/Kolkata')
        )::int AS today
      FROM catalog.curation_item WHERE shop_id = ${shopId}::uuid`;
    if ((counts?.open ?? 0) >= LOCAL_ITEM_LIMITS.openProposalsPerShop) {
      throw new AppError(
        429,
        ErrorCode.RATE_LIMITED,
        'Too many items are waiting for the catalogue team; add the medicine from the catalogue, or wait'
      );
    }
    if ((counts?.today ?? 0) >= LOCAL_ITEM_LIMITS.newPerShopPerDay) {
      throw new AppError(429, ErrorCode.RATE_LIMITED, 'Too many new local items today; try again tomorrow');
    }
  }

  return {
    /** `inventory.addSku`: a master brand pack. The pack size always comes from the catalogue. */
    async addSku(tx: Tx, actor: InventoryActor, p: AddSkuCommand): Promise<SkuResult> {
      const { shopId, membershipId } = actor.access;
      // A re-sent id: the same item again (through its alias if it was merged), or a refusal for another medicine.
      const sameAs = (row: { id: string; brandProductId: string | null }): SkuResult => {
        if (row.brandProductId !== p.brandProductId) throw idReused();
        return { skuId: row.id, merged: row.id !== p.skuId };
      };

      const prior = await findShopSku(tx, shopId, p.skuId);
      if (prior) return sameAs(prior);
      const brand = await tx.brandProduct.findUnique({
        where: { id: p.brandProductId },
        select: { status: true, unitsPerPack: true, baseUnit: true }
      });
      if (!brand || brand.status !== 'ACTIVE') throw notFound('Medicine not found in the catalogue, or discontinued');
      const existing = await activeForBrand(tx, shopId, p.brandProductId);
      if (existing) return merged(tx, shopId, p.skuId, existing.id);

      const { count } = await tx.shopSku.createMany({
        data: [
          {
            shopId,
            id: p.skuId,
            brandProductId: p.brandProductId,
            unitsPerPack: brand.unitsPerPack,
            baseUnit: brand.baseUnit,
            rack: p.rack ?? null,
            reorderLevelBase: p.reorderLevelBase ?? 0,
            createdBy: membershipId
          }
        ],
        skipDuplicates: true
      });
      if (count === 0) {
        // Another push for this shop won between our checks and the insert; it has committed, so it is visible now.
        const again = await findShopSku(tx, shopId, p.skuId);
        if (again) return sameAs(again);
        const winner = await activeForBrand(tx, shopId, p.brandProductId);
        if (winner) return merged(tx, shopId, p.skuId, winner.id);
        throw lostRace();
      }
      await appendAudit(tx, shopId, {
        action: 'inventory.sku_added',
        entityType: 'shop_sku',
        entityId: p.skuId,
        actorPersonId: actor.personId,
        data: { brandProductId: p.brandProductId }
      });
      return { skuId: p.skuId, merged: false };
    },

    /**
     * `inventory.addLocalItem`: an item not found in the master. It gets no brand, so it stays blocked from sale
     * (fail closed) until the catalogue team links it; the curation proposal is written in the same transaction.
     */
    async addLocalItem(tx: Tx, actor: InventoryActor, p: AddLocalItemCommand): Promise<SkuResult> {
      const { shopId, membershipId } = actor.access;
      const name = normaliseLocalName(p.name);
      const pack = { unitsPerPack: p.unitsPerPack, baseUnit: p.baseUnit };
      const sameAs = async (row: {
        id: string;
        localName: string | null;
        unitsPerPack: number;
        baseUnit: string;
      }): Promise<SkuResult> => {
        const [same] = await tx.$queryRaw<{ same: boolean }[]>`SELECT lower(${row.localName}) = lower(${name}) AS same`;
        if (!same?.same || row.unitsPerPack !== pack.unitsPerPack || row.baseUnit !== pack.baseUnit) throw idReused();
        return { skuId: row.id, merged: row.id !== p.skuId };
      };

      const prior = await findShopSku(tx, shopId, p.skuId);
      if (prior) return await sameAs(prior);
      const existing = await activeForLocalName(tx, shopId, name, pack);
      if (existing) return merged(tx, shopId, p.skuId, existing.id);
      await assertLocalItemQuota(tx, shopId);

      const { count } = await tx.shopSku.createMany({
        data: [
          {
            shopId,
            id: p.skuId,
            brandProductId: null,
            localName: name,
            localManufacturer: p.manufacturer ?? null,
            localPackLabel: p.packLabel ?? null,
            unitsPerPack: p.unitsPerPack,
            baseUnit: p.baseUnit,
            rack: p.rack ?? null,
            reorderLevelBase: p.reorderLevelBase ?? 0,
            createdBy: membershipId
          }
        ],
        skipDuplicates: true
      });
      if (count === 0) {
        const again = await findShopSku(tx, shopId, p.skuId);
        if (again) return await sameAs(again);
        const winner = await activeForLocalName(tx, shopId, name, pack);
        if (winner) return merged(tx, shopId, p.skuId, winner.id);
        throw lostRace();
      }

      const curationItemId = newId();
      await tx.curationItem.createMany({
        data: [
          {
            shopId,
            id: curationItemId,
            shopSkuId: p.skuId,
            proposedName: name,
            proposedManufacturer: p.manufacturer ?? null,
            proposedPackLabel: p.packLabel ?? null,
            proposedComposition: p.composition ?? null,
            gtin: p.gtin ?? null,
            unitsPerPack: p.unitsPerPack,
            baseUnit: p.baseUnit
          }
        ]
      });
      // Ids only: the item name stays out of the audit trail and logs.
      await appendAudit(tx, shopId, {
        action: 'inventory.local_item_added',
        entityType: 'shop_sku',
        entityId: p.skuId,
        actorPersonId: actor.personId,
        data: { curationItemId }
      });
      return { skuId: p.skuId, merged: false };
    },

    /** `inventory.updateSku`: rack, reorder level, and (owner or pharmacist) the active flag. */
    async updateSku(tx: Tx, actor: InventoryActor, p: UpdateSkuCommand): Promise<{ skuId: string }> {
      const { shopId } = actor.access;
      // Row-level security hides other shops' items (and aliases), so their ids get exactly the same answer as
      // unknown ones. A merged device id resolves to the item it was merged onto.
      const sku = await findShopSku(tx, shopId, p.skuId);
      if (!sku) throw notFound('Item not found');
      if (p.active !== undefined && !canChangeActive(actor.access)) {
        throw forbidden('Only the owner or the pharmacist can deactivate or reactivate an item');
      }

      const changes: { rack?: string | null; reorderLevelBase?: number; active?: boolean } = {};
      if (p.rack !== undefined && p.rack !== sku.rack) changes.rack = p.rack;
      if (p.reorderLevelBase !== undefined && p.reorderLevelBase !== sku.reorderLevelBase) {
        changes.reorderLevelBase = p.reorderLevelBase;
      }
      if (p.active !== undefined && p.active !== sku.active) changes.active = p.active;
      const fields = Object.keys(changes);
      if (fields.length === 0) return { skuId: sku.id };

      const duplicate = () =>
        conflict('Another active item already has this medicine or name; use that one instead', {
          skuId: sku.id
        });
      if (changes.active === true) {
        const other = sku.brandProductId
          ? await activeForBrand(tx, shopId, sku.brandProductId, sku.id)
          : await activeForLocalName(tx, shopId, sku.localName ?? '', sku, { unlinkedOnly: true, exceptId: sku.id });
        if (other) throw duplicate();
      }
      try {
        await tx.shopSku.updateMany({ where: { shopId, id: sku.id }, data: changes });
      } catch (err) {
        if (hasSqlState(err, '23505')) throw duplicate();
        throw err;
      }
      await appendAudit(tx, shopId, {
        action: 'inventory.sku_updated',
        entityType: 'shop_sku',
        entityId: sku.id,
        actorPersonId: actor.personId,
        data: { fields, ...(changes.active !== undefined ? { active: changes.active } : {}) }
      });
      return { skuId: sku.id };
    }
  };
}

export type InventoryService = ReturnType<typeof createInventoryService>;
