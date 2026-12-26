import { type z } from 'zod';
import {
  type CurationItem,
  type curationQueueQuerySchema,
  type curationRejectBodySchema,
  ErrorCode,
  type proposeLinkBodySchema
} from '@chemist/contracts';
import { isUuid } from '@chemist/domain';
import { appendAudit } from '../../db/audit.js';
import { type Db, type Tx } from '../../db/client.js';
import { withOpsInShop } from '../../db/tenancy.js';
import { type CurationItem as CurationRow } from '../../generated/prisma/client.js';
import { hasSqlState } from '../../shared/db-errors.js';
import { AppError, badRequest, conflict, forbidden, notFound } from '../../shared/errors.js';
import { type CatalogService } from '../catalog/catalog.service.js';
import { type OpsRole, withOps } from '../ops/verification.service.js';

type QueueQuery = z.infer<typeof curationQueueQuerySchema>;
type ProposeLink = z.infer<typeof proposeLinkBodySchema>;
type Reject = z.infer<typeof curationRejectBodySchema>;

export interface CurationServiceDeps {
  db: Db;
  catalog: CatalogService;
  rolesOf: (personId: string) => Promise<OpsRole[]>;
}

const EDITOR: OpsRole[] = ['REGULATORY_EDITOR'];
const APPROVER: OpsRole[] = ['REGULATORY_APPROVER'];
const ANY_REGULATORY: OpsRole[] = ['REGULATORY_EDITOR', 'REGULATORY_APPROVER'];

const fourEyes = (message: string) => new AppError(403, ErrorCode.FOUR_EYES_REQUIRED, message);
const alreadyDecided = () => conflict('This item has already moved on; reload the queue');
const duplicate = () =>
  conflict('The shop already has this medicine as an active item; reject this one as DUPLICATE instead');
const itemNotFound = () => notFound('Curation item not found');

/** Map database refusals onto stable API errors (the API checks first; these catch races and bugs). */
function translate(err: unknown): never {
  if (err instanceof AppError) throw err;
  if (hasSqlState(err, '23505')) throw duplicate();
  if (hasSqlState(err, '42501') || hasSqlState(err, '23514')) {
    throw conflict('This change is no longer allowed in the current state; reload and try again');
  }
  throw err;
}

export function toCurationItem(r: CurationRow): CurationItem {
  return {
    id: r.id,
    shopId: r.shopId,
    shopSkuId: r.shopSkuId,
    proposedName: r.proposedName,
    proposedManufacturer: r.proposedManufacturer,
    proposedPackLabel: r.proposedPackLabel,
    proposedComposition: r.proposedComposition,
    gtin: r.gtin,
    unitsPerPack: r.unitsPerPack,
    baseUnit: r.baseUnit,
    state: r.state,
    linkBrandProductId: r.linkBrandProductId,
    linkProposedBy: r.linkProposedBy,
    decidedBy: r.decidedBy,
    rejectReason: r.rejectReason,
    createdAt: r.createdAt.toISOString()
  };
}

/**
 * Catalogue team queue for shop-local items (maker-checker). An editor proposes the master brand pack an item is,
 * a different approver confirms it, and only then does the shop item get its brand (until then it stays blocked
 * from sale). The API checks roles and four-eyes first for clear errors; RLS policies, CHECK constraints and the
 * transition trigger enforce the same rules again in the database. Every decision goes into the shop's audit chain.
 */
export function createCurationService(deps: CurationServiceDeps) {
  const { db, catalog, rolesOf } = deps;

  async function requireRole(personId: string, needed: OpsRole[]) {
    const roles = await rolesOf(personId);
    if (!needed.some((r) => roles.includes(r))) throw forbidden('This needs a regulatory ops role you do not have');
  }

  /**
   * Find an item through the ops queue policy. The database re-checks the role and shows only items of verified
   * (ACTIVE) shops and, while open, whose shop item is still active; anything else is "not found".
   */
  async function locate(opsPersonId: string, id: string): Promise<CurationRow> {
    if (!isUuid(id)) throw itemNotFound();
    const row = await withOps(db, opsPersonId, (tx) => tx.curationItem.findFirst({ where: { id } }));
    if (!row) throw itemNotFound();
    return row;
  }

  /** Conflict of interest: nobody curates items of a shop they are a member of. Runs in the shop's context. */
  async function assertIndependent(tx: Tx, opsPersonId: string) {
    const member = await tx.membership.findFirst({ where: { personId: opsPersonId }, select: { id: true } });
    if (member) throw fourEyes('You cannot decide items of a shop you are a member of');
  }

  /**
   * Only an active, fully classified master pack of the same size can stand in for a local item (fail closed). Pass
   * the transaction that makes the decision, so the check and the decision see the same catalogue.
   */
  async function assertLinkable(brandProductId: string, item: CurationRow, client: Db | Tx = db) {
    const brand = await client.brandProduct.findUnique({
      where: { id: brandProductId },
      select: { status: true, unitsPerPack: true, baseUnit: true }
    });
    if (!brand || brand.status !== 'ACTIVE') throw notFound('Medicine not found in the catalogue, or discontinued');
    if (brand.baseUnit !== item.baseUnit || brand.unitsPerPack !== item.unitsPerPack) {
      throw badRequest(
        `brandProductId: pack size differs (${brand.unitsPerPack} ${brand.baseUnit} vs ${item.unitsPerPack} ${item.baseUnit}); ` +
          'reject the item instead so the shop adds the master pack'
      );
    }
    const classes = (await catalog.classify([brandProductId], client)).get(brandProductId) ?? ['UNCLASSIFIED'];
    if (classes.includes('UNCLASSIFIED')) {
      throw badRequest('brandProductId: this medicine is not fully classified yet; classify it first');
    }
  }

  return {
    /** The queue (verified shops only, open items of inactive shop items hidden: see the ops_read policy). */
    async list(opsPersonId: string, query: QueueQuery): Promise<{ items: CurationItem[]; next: string | null }> {
      await requireRole(opsPersonId, ANY_REGULATORY);
      const rows = await withOps(db, opsPersonId, (tx) =>
        tx.curationItem.findMany({
          where: {
            ...(query.state ? { state: query.state } : {}),
            ...(query.after ? { id: { gt: query.after } } : {})
          },
          orderBy: { id: 'asc' },
          take: query.limit + 1
        })
      );
      const hasMore = rows.length > query.limit;
      const page = hasMore ? rows.slice(0, query.limit) : rows;
      return { items: page.map(toCurationItem), next: hasMore ? (page.at(-1)?.id ?? null) : null };
    },

    /** Maker step (editor): which master pack this local item is. */
    async proposeLink(opsPersonId: string, id: string, body: ProposeLink): Promise<void> {
      await requireRole(opsPersonId, EDITOR);
      const item = await locate(opsPersonId, id);
      if (item.state !== 'PROPOSED') throw alreadyDecided();
      await assertLinkable(body.brandProductId, item);
      await withOpsInShop(db, item.shopId, opsPersonId, async (tx) => {
        await assertIndependent(tx, opsPersonId);
        const { count } = await tx.curationItem.updateMany({
          where: { shopId: item.shopId, id: item.id, state: 'PROPOSED' },
          data: {
            state: 'LINK_PROPOSED',
            linkBrandProductId: body.brandProductId,
            linkProposedBy: opsPersonId,
            linkProposedAt: new Date()
          }
        });
        if (count !== 1) throw alreadyDecided();
        await appendAudit(tx, item.shopId, {
          action: 'curation.link_proposed',
          entityType: 'curation_item',
          entityId: item.id,
          actorPersonId: opsPersonId,
          data: { shopSkuId: item.shopSkuId, brandProductId: body.brandProductId }
        });
      }).catch(translate);
    },

    /** Checker step (a different approver): the shop item gets the brand in the same transaction. */
    async approve(opsPersonId: string, id: string): Promise<void> {
      await requireRole(opsPersonId, APPROVER);
      const item = await locate(opsPersonId, id);
      if (item.state !== 'LINK_PROPOSED' || !item.linkBrandProductId) throw alreadyDecided();
      if (item.linkProposedBy === opsPersonId) throw fourEyes('You cannot approve a link you proposed');
      const brandProductId = item.linkBrandProductId;
      await withOpsInShop(db, item.shopId, opsPersonId, async (tx) => {
        await assertIndependent(tx, opsPersonId);
        // Checked again now, in the deciding transaction: the pack may have been discontinued or reclassified since
        // the proposal.
        await assertLinkable(brandProductId, item, tx);
        const other = await tx.shopSku.findFirst({
          where: { shopId: item.shopId, brandProductId, active: true, id: { not: item.shopSkuId } },
          select: { id: true }
        });
        if (other) throw duplicate();
        const decided = await tx.curationItem.updateMany({
          where: {
            shopId: item.shopId,
            id: item.id,
            state: 'LINK_PROPOSED',
            linkBrandProductId: brandProductId,
            linkProposedBy: { not: opsPersonId }
          },
          data: { state: 'LINKED', decidedBy: opsPersonId, decidedAt: new Date() }
        });
        if (decided.count !== 1) throw alreadyDecided();
        const linked = await tx.shopSku.updateMany({
          where: { shopId: item.shopId, id: item.shopSkuId, brandProductId: null },
          data: { brandProductId }
        });
        if (linked.count !== 1) throw conflict('This shop item has changed; reload the queue');
        await appendAudit(tx, item.shopId, {
          action: 'curation.linked',
          entityType: 'curation_item',
          entityId: item.id,
          actorPersonId: opsPersonId,
          data: { shopSkuId: item.shopSkuId, brandProductId }
        });
      }).catch(translate);
      await catalog.invalidateOfflineVersion();
    },

    /** Either role closes an open item; the shop item stays blocked (the shop can add the master pack instead). */
    async reject(opsPersonId: string, id: string, body: Reject): Promise<void> {
      await requireRole(opsPersonId, ANY_REGULATORY);
      const item = await locate(opsPersonId, id);
      if (item.state !== 'PROPOSED' && item.state !== 'LINK_PROPOSED') throw alreadyDecided();
      await withOpsInShop(db, item.shopId, opsPersonId, async (tx) => {
        await assertIndependent(tx, opsPersonId);
        const { count } = await tx.curationItem.updateMany({
          where: { shopId: item.shopId, id: item.id, state: { in: ['PROPOSED', 'LINK_PROPOSED'] } },
          data: {
            state: 'REJECTED',
            decidedBy: opsPersonId,
            decidedAt: new Date(),
            rejectReason: body.reason,
            rejectNote: body.note ?? null
          }
        });
        if (count !== 1) throw alreadyDecided();
        await appendAudit(tx, item.shopId, {
          action: 'curation.rejected',
          entityType: 'curation_item',
          entityId: item.id,
          actorPersonId: opsPersonId,
          data: { shopSkuId: item.shopSkuId, reason: body.reason }
        });
      }).catch(translate);
    }
  };
}

export type CurationService = ReturnType<typeof createCurationService>;
