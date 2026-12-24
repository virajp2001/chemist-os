import { isUuid } from '@chemist/domain';
import { ErrorCode } from '@chemist/contracts';
import { appendAudit } from '../../db/audit.js';
import { type Db, type Tx } from '../../db/client.js';
import { enqueueEvent } from '../../db/outbox.js';
import { withShop } from '../../db/tenancy.js';
import { AppError, conflict, forbidden, notFound } from '../../shared/errors.js';
import { type AuthGuards } from '../identity/auth.guard.js';
import { type ShopService } from '../shop/shop.service.js';

export type OpsRole = 'LICENCE_REVIEWER' | 'LICENCE_APPROVER' | 'REGULATORY_EDITOR' | 'REGULATORY_APPROVER';
type VerifiedVia = 'ONDLS' | 'STATE_PORTAL' | 'MANUAL';

/**
 * Run `fn` as an ops person. RLS then lets the transaction read the verification queue, but only
 * if the database itself finds an active ops role grant for that person (policy ops_review).
 */
export async function withOps<T>(db: Db, opsPersonId: string, fn: (tx: Tx) => Promise<T>): Promise<T> {
  if (!isUuid(opsPersonId)) throw new TypeError('withOps: opsPersonId must be a UUID');
  return db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT set_config('app.ops_person_id', ${opsPersonId}, true)`;
    return fn(tx);
  });
}

const fourEyes = (message: string) => new AppError(403, ErrorCode.FOUR_EYES_REQUIRED, message);
const alreadyDecided = () => conflict('This request has already moved on; reload the queue');

export interface VerificationServiceDeps {
  db: Db;
  shops: ShopService;
  guards: AuthGuards;
}

export function createVerificationService(deps: VerificationServiceDeps) {
  const { db, shops, guards } = deps;

  async function rolesOf(personId: string): Promise<OpsRole[]> {
    const grants = await db.opsRoleGrant.findMany({ where: { personId, revokedAt: null }, select: { role: true } });
    return grants.map((g) => g.role);
  }

  /** Locate a request through the ops queue policy; returns its shop. */
  async function locate(opsPersonId: string, requestId: string) {
    if (!isUuid(requestId)) throw notFound('Verification request not found');
    const req = await withOps(db, opsPersonId, (tx) => tx.verificationRequest.findFirst({ where: { id: requestId } }));
    if (!req) throw notFound('Verification request not found');
    return req;
  }

  /** Conflict of interest: nobody reviews a shop they belong to or a request they submitted. */
  async function assertIndependent(tx: Tx, shopId: string, opsPersonId: string, submittedBy: string) {
    if (submittedBy === opsPersonId) throw fourEyes('You cannot review a request you submitted');
    const member = await tx.membership.findFirst({ where: { personId: opsPersonId } });
    if (member) throw fourEyes('You cannot review a shop you are a member of');
    void shopId;
  }

  return {
    rolesOf,

    async queue(opsPersonId: string) {
      const rows = await withOps(db, opsPersonId, (tx) =>
        tx.verificationRequest.findMany({
          where: { state: { in: ['SUBMITTED', 'RECOMMENDED'] } },
          include: { shop: { select: { name: true, stateCode: true, districtLgdCode: true } } },
          orderBy: { submittedAt: 'asc' },
          take: 100
        })
      );
      return rows.map((r) => ({
        id: r.id,
        shopId: r.shopId,
        shopName: r.shop.name,
        stateCode: r.shop.stateCode,
        districtLgdCode: r.shop.districtLgdCode,
        state: r.state as 'SUBMITTED' | 'RECOMMENDED',
        submittedAt: r.submittedAt.toISOString(),
        reviewedBy: r.reviewedBy
      }));
    },

    async detail(opsPersonId: string, requestId: string) {
      const req = await locate(opsPersonId, requestId);
      const shop = await withShop(db, req.shopId, (tx) => shops.loadDetail(tx, req.shopId));
      return {
        request: {
          id: req.id,
          state: req.state,
          submittedAt: req.submittedAt.toISOString(),
          reviewedBy: req.reviewedBy,
          reviewNote: req.reviewNote,
          verifiedVia: req.verifiedVia
        },
        shop
      };
    },

    /** Maker step. Reject closes the request; a recommendation waits for a different approver. */
    async review(
      opsPersonId: string,
      requestId: string,
      input:
        | { decision: 'RECOMMEND_APPROVAL'; verifiedVia: VerifiedVia; note?: string | undefined }
        | { decision: 'REJECT'; reason: string }
    ) {
      const req = await locate(opsPersonId, requestId);
      await withShop(db, req.shopId, async (tx) => {
        await assertIndependent(tx, req.shopId, opsPersonId, req.submittedBy);
        const now = new Date();
        const data =
          input.decision === 'REJECT'
            ? {
                state: 'REJECTED' as const,
                openShopId: null,
                decidedBy: opsPersonId,
                decidedAt: now,
                rejectionReason: input.reason
              }
            : {
                state: 'RECOMMENDED' as const,
                reviewedBy: opsPersonId,
                reviewedAt: now,
                verifiedVia: input.verifiedVia,
                reviewNote: input.note ?? null
              };
        const { count } = await tx.verificationRequest.updateMany({
          where: { shopId: req.shopId, id: req.id, state: 'SUBMITTED' },
          data
        });
        if (count !== 1) throw alreadyDecided();
        const action = input.decision === 'REJECT' ? 'verification.rejected' : 'verification.recommended';
        await appendAudit(tx, req.shopId, {
          action,
          entityType: 'verification_request',
          entityId: req.id,
          actorPersonId: opsPersonId
        });
        if (input.decision === 'REJECT') {
          await enqueueEvent(tx, {
            topic: 'shop.verification_rejected',
            shopId: req.shopId,
            payload: { shopId: req.shopId, requestId: req.id }
          });
        }
      });
    },

    /** Checker step: a different person approves; licences and pharmacists become verified, the shop active. */
    async approve(opsPersonId: string, requestId: string) {
      const req = await locate(opsPersonId, requestId);
      const verifiedPersons = await withShop(db, req.shopId, async (tx) => {
        await assertIndependent(tx, req.shopId, opsPersonId, req.submittedBy);
        if (req.reviewedBy === opsPersonId) throw fourEyes('The approver must be a different person from the reviewer');
        const now = new Date();
        const { count } = await tx.verificationRequest.updateMany({
          where: { shopId: req.shopId, id: req.id, state: 'RECOMMENDED', reviewedBy: { not: opsPersonId } },
          data: { state: 'APPROVED', openShopId: null, decidedBy: opsPersonId, decidedAt: now }
        });
        if (count !== 1) throw alreadyDecided();
        const fresh = await tx.verificationRequest.findUniqueOrThrow({
          where: { shopId_id: { shopId: req.shopId, id: req.id } }
        });

        const licences = await tx.drugLicence.updateMany({
          where: { shopId: req.shopId, verificationStatus: 'PENDING' },
          data: {
            verificationStatus: 'VERIFIED',
            verifiedAt: now,
            verifiedVia: fresh.verifiedVia,
            verifiedBy: opsPersonId
          }
        });
        const pending = await tx.pharmacist.findMany({
          where: { shopId: req.shopId, active: true, verificationStatus: 'PENDING' },
          include: { membership: { select: { personId: true } } }
        });
        await tx.pharmacist.updateMany({
          where: { shopId: req.shopId, id: { in: pending.map((p) => p.id) } },
          data: { verificationStatus: 'VERIFIED', verifiedAt: now }
        });
        await tx.shop.updateMany({
          where: { id: req.shopId, status: 'PENDING_VERIFICATION' },
          data: { status: 'ACTIVE', verifiedAt: now }
        });
        await appendAudit(tx, req.shopId, {
          action: 'verification.approved',
          entityType: 'verification_request',
          entityId: req.id,
          actorPersonId: opsPersonId,
          data: { licences: licences.count, pharmacists: pending.length }
        });
        await enqueueEvent(tx, {
          topic: 'shop.verified',
          shopId: req.shopId,
          payload: { shopId: req.shopId, requestId: req.id }
        });
        return pending.flatMap((p) => (p.membership ? [p.membership.personId] : []));
      });
      // Newly verified pharmacists get Rx sign-off now, not when the membership cache expires.
      await Promise.all(verifiedPersons.map((personId) => guards.forgetMembership(req.shopId, personId)));
    },

    /** Either ops role may reject an open request (for example an approver disagreeing with a recommendation). */
    async reject(opsPersonId: string, requestId: string, reason: string) {
      const req = await locate(opsPersonId, requestId);
      await withShop(db, req.shopId, async (tx) => {
        await assertIndependent(tx, req.shopId, opsPersonId, req.submittedBy);
        const { count } = await tx.verificationRequest.updateMany({
          where: { shopId: req.shopId, id: req.id, state: { in: ['SUBMITTED', 'RECOMMENDED'] } },
          data: {
            state: 'REJECTED',
            openShopId: null,
            decidedBy: opsPersonId,
            decidedAt: new Date(),
            rejectionReason: reason
          }
        });
        if (count !== 1) throw alreadyDecided();
        await appendAudit(tx, req.shopId, {
          action: 'verification.rejected',
          entityType: 'verification_request',
          entityId: req.id,
          actorPersonId: opsPersonId
        });
        await enqueueEvent(tx, {
          topic: 'shop.verification_rejected',
          shopId: req.shopId,
          payload: { shopId: req.shopId, requestId: req.id }
        });
      });
    },

    forbiddenUnless(roles: OpsRole[], needed: OpsRole[]) {
      if (!needed.some((r) => roles.includes(r))) throw forbidden('This needs an ops role you do not have');
    }
  };
}

export type VerificationService = ReturnType<typeof createVerificationService>;
