import { latLngToCell } from 'h3-js';
import { type FastifyBaseLogger } from 'fastify';
import { ErrorCode, type OnboardingRequirement, type ShopDetail } from '@chemist/contracts';
import { isInIndia, isValidPincode, newId, normalizeGstin, normalizeLicenceNo } from '@chemist/domain';
import { Prisma } from '../../generated/prisma/client.js';
import { appendAudit } from '../../db/audit.js';
import { type Db, type Tx } from '../../db/client.js';
import { enqueueEvent } from '../../db/outbox.js';
import { withPerson, withShop } from '../../db/tenancy.js';
import { type Cache } from '../../infra/redis.js';
import { AppError, badRequest, conflict, notFound } from '../../shared/errors.js';
import { type PiiCrypto } from '../../shared/pii-crypto.js';
import { type AuthGuards, type ShopAccess } from '../identity/auth.guard.js';
import { findOrCreatePerson } from '../identity/identity.repo.js';
import { parsePhone } from '../identity/otp.service.js';

export const ONBOARDING_RULES = {
  /** GPS accuracy needed before verification: the pin must find the shop, not the village. */
  maxAccuracyM: 50,
  /** Shops one person may have waiting for verification at a time (anti-spam). */
  maxPendingShopsPerOwner: 3,
  retailForms: ['FORM_20', 'FORM_21'] as const,
  refCacheSeconds: 3_600
} as const;

const OPEN_STATES = ['SUBMITTED', 'RECOMMENDED'] as const;

type GstStatus = 'REGISTERED' | 'COMPOSITION' | 'UNREGISTERED';
type LicenceForm = ShopDetail['licences'][number]['form'];

const locked = (message: string) => new AppError(409, ErrorCode.SHOP_LOCKED, message);
const todayUtc = () => new Date(new Date().toISOString().slice(0, 10));
const isoDay = (d: Date) => d.toISOString().slice(0, 10);

/** GSTIN rules: required and valid when registered (regular or composition), absent when unregistered. */
function checkGst(status: GstStatus, gstin: string | null | undefined): string | null {
  if (status === 'UNREGISTERED') {
    if (gstin) throw badRequest('gstin: leave empty for an unregistered shop');
    return null;
  }
  if (!gstin) return null; // allowed while onboarding; required before verification (missing: GSTIN)
  const normalized = normalizeGstin(gstin);
  if (!normalized) throw badRequest('gstin: not a valid GSTIN (check the 15 characters)');
  return normalized;
}

export interface ShopServiceDeps {
  db: Db;
  redis: Cache;
  crypto: PiiCrypto;
  guards: AuthGuards;
  log: FastifyBaseLogger;
}

export function createShopService(deps: ShopServiceDeps) {
  const { db, redis, crypto, guards } = deps;

  async function cached<T>(key: string, load: () => Promise<T>): Promise<T> {
    try {
      const hit = await redis.get(key);
      if (hit) return JSON.parse(hit) as T;
    } catch {
      // cache down: read from the database
    }
    const value = await load();
    await redis.set(key, JSON.stringify(value), 'EX', ONBOARDING_RULES.refCacheSeconds).catch(() => undefined);
    return value;
  }

  /** `client` is the open transaction when there is one, so no second pool connection is taken. */
  async function assertState(code: string, field: string, client: Db | Tx = db) {
    const state = await client.state.findUnique({ where: { code } });
    if (!state) throw badRequest(`${field}: unknown state code "${code}"`);
  }

  async function assertDistrict(stateCode: string, lgdCode: number, client: Db | Tx = db) {
    const district = await client.district.findUnique({ where: { lgdCode } });
    if (!district || district.stateCode !== stateCode) {
      throw badRequest('districtLgdCode: not a district of the selected state');
    }
  }

  async function openRequest(tx: Tx, shopId: string) {
    return tx.verificationRequest.findFirst({ where: { shopId, state: { in: [...OPEN_STATES] } } });
  }

  async function assertEditable(tx: Tx, shopId: string) {
    if (await openRequest(tx, shopId)) {
      throw locked('Verification is in progress; withdraw the request to make changes');
    }
  }

  /** Profile update inside an existing shop transaction (used by PATCH and by the offline sync command). */
  async function updateInTx(
    tx: Tx,
    access: ShopAccess,
    actorPersonId: string,
    patch: {
      name?: string | undefined;
      addressLine?: string | undefined;
      pincode?: string | undefined;
      stateCode?: string | undefined;
      districtLgdCode?: number | undefined;
      tier?: ShopDetail['tier'] | undefined;
      gstStatus?: GstStatus | undefined;
      gstin?: string | null | undefined;
    }
  ): Promise<ShopDetail> {
    if (patch.pincode !== undefined && !isValidPincode(patch.pincode)) {
      throw badRequest('pincode: must be 6 digits, not starting with 0');
    }
    await assertEditable(tx, access.shopId);
    const shop = await tx.shop.findUniqueOrThrow({ where: { id: access.shopId } });
    const moving = patch.stateCode !== undefined || patch.districtLgdCode !== undefined;
    if (moving && shop.status !== 'PENDING_VERIFICATION') {
      throw locked('A verified shop cannot move: the drug licence belongs to the premises. Contact support.');
    }
    const stateCode = patch.stateCode ?? shop.stateCode;
    const districtLgdCode = patch.districtLgdCode ?? shop.districtLgdCode;
    if (moving) {
      await assertState(stateCode, 'stateCode', tx);
      await assertDistrict(stateCode, districtLgdCode, tx);
    }
    const gstStatus = patch.gstStatus ?? shop.gstStatus;
    const gstin = checkGst(gstStatus, patch.gstin === undefined ? shop.gstin : patch.gstin);
    await tx.shop.update({
      where: { id: access.shopId },
      data: {
        ...(patch.name ? { name: patch.name } : {}),
        ...(patch.addressLine ? { addressLine: patch.addressLine } : {}),
        ...(patch.pincode ? { pincode: patch.pincode } : {}),
        ...(patch.tier ? { tier: patch.tier } : {}),
        stateCode,
        districtLgdCode,
        gstStatus,
        gstin
      }
    });
    const fields = Object.keys(patch).filter((k) => patch[k as keyof typeof patch] !== undefined);
    await audit(tx, access.shopId, actorPersonId, 'shop.updated', 'shop', access.shopId, { fields });
    return loadDetail(tx, access.shopId);
  }

  async function loadDetail(tx: Tx, shopId: string): Promise<ShopDetail> {
    const shop = await tx.shop.findUnique({
      where: { id: shopId },
      include: {
        district: { select: { name: true } },
        licences: { orderBy: { createdAt: 'asc' } },
        pharmacists: { orderBy: { createdAt: 'asc' } }
      }
    });
    if (!shop) throw notFound('Shop not found');
    const [loc] = await tx.$queryRaw<{ lat: number; lng: number }[]>`
      SELECT ST_Y(location::geometry) AS lat, ST_X(location::geometry) AS lng
      FROM shop.shop WHERE id = ${shopId}::uuid AND location IS NOT NULL`;
    const open = await openRequest(tx, shopId);
    const latest =
      open ?? (await tx.verificationRequest.findFirst({ where: { shopId }, orderBy: { submittedAt: 'desc' } }));

    const today = todayUtc();
    const missing: OnboardingRequirement[] = [];
    if (!loc) missing.push('LOCATION');
    else if ((shop.locationAccuracyM ?? Infinity) > ONBOARDING_RULES.maxAccuracyM) missing.push('ACCURATE_LOCATION');
    const hasRetail = shop.licences.some(
      (l) =>
        (ONBOARDING_RULES.retailForms as readonly string[]).includes(l.form) &&
        l.validTo > today &&
        l.verificationStatus !== 'REJECTED'
    );
    if (!hasRetail) missing.push('RETAIL_LICENCE');
    if (!shop.pharmacists.some((p) => p.active)) missing.push('PHARMACIST');
    if (shop.gstStatus !== 'UNREGISTERED' && !shop.gstin) missing.push('GSTIN');

    return {
      id: shop.id,
      name: shop.name,
      status: shop.status,
      tier: shop.tier,
      addressLine: shop.addressLine,
      pincode: shop.pincode,
      stateCode: shop.stateCode,
      districtLgdCode: shop.districtLgdCode,
      districtName: shop.district.name,
      location: loc ? { lat: Number(loc.lat), lng: Number(loc.lng), accuracyM: shop.locationAccuracyM ?? 0 } : null,
      gstStatus: shop.gstStatus,
      gstin: shop.gstin,
      verifiedAt: shop.verifiedAt?.toISOString() ?? null,
      licences: shop.licences.map((l) => ({
        id: l.id,
        form: l.form,
        licenceNo: l.licenceNo,
        issuingState: l.issuingState,
        validFrom: l.validFrom ? isoDay(l.validFrom) : null,
        validTo: isoDay(l.validTo),
        verificationStatus: l.verificationStatus
      })),
      pharmacists: shop.pharmacists.map((p) => ({
        id: p.id,
        fullName: p.fullName,
        councilState: p.councilState,
        registrationNo: p.registrationNo,
        membershipId: p.membershipId,
        active: p.active,
        verificationStatus: p.verificationStatus
      })),
      onboarding: {
        missing,
        canSubmit: missing.length === 0 && !open,
        openRequest: latest
          ? {
              id: latest.id,
              state: latest.state,
              submittedAt: latest.submittedAt.toISOString(),
              decidedAt: latest.decidedAt?.toISOString() ?? null,
              rejectionReason: latest.rejectionReason
            }
          : null
      }
    };
  }

  const audit = (
    tx: Tx,
    shopId: string,
    actorPersonId: string,
    action: string,
    entityType: string,
    entityId: string,
    data = {}
  ) => appendAudit(tx, shopId, { action, entityType, entityId, actorPersonId, data });

  return {
    loadDetail,

    listStates: () =>
      cached('ref:states', () =>
        db.state.findMany({ orderBy: { name: 'asc' }, select: { code: true, name: true, kind: true } })
      ),

    async listDistricts(stateCode: string) {
      const code = stateCode.toUpperCase();
      if (!/^[A-Z]{2,3}$/.test(code)) throw notFound('State not found');
      return cached(`ref:districts:${code}`, () =>
        db.district.findMany({
          where: { stateCode: code },
          orderBy: { name: 'asc' },
          select: { lgdCode: true, name: true, stateCode: true }
        })
      );
    },

    async create(
      personId: string,
      input: {
        name: string;
        addressLine: string;
        pincode: string;
        stateCode: string;
        districtLgdCode: number;
        tier: ShopDetail['tier'];
        gstStatus: GstStatus;
        gstin?: string | undefined;
      }
    ): Promise<ShopDetail> {
      if (!isValidPincode(input.pincode)) throw badRequest('pincode: must be 6 digits, not starting with 0');
      const gstin = checkGst(input.gstStatus, input.gstin);
      await assertState(input.stateCode, 'stateCode');
      await assertDistrict(input.stateCode, input.districtLgdCode);

      const pending = await withPerson(db, personId, (tx) =>
        tx.membership.count({
          where: { personId, role: 'OWNER', active: true, shop: { status: 'PENDING_VERIFICATION' } }
        })
      );
      if (pending >= ONBOARDING_RULES.maxPendingShopsPerOwner) {
        throw conflict(`You already have ${pending} shops waiting for verification`);
      }

      const shopId = newId();
      const membershipId = newId();
      return withShop(db, shopId, async (tx) => {
        await tx.shop.create({
          data: {
            id: shopId,
            name: input.name,
            tier: input.tier,
            addressLine: input.addressLine,
            pincode: input.pincode,
            stateCode: input.stateCode,
            districtLgdCode: input.districtLgdCode,
            gstStatus: input.gstStatus,
            gstin
          }
        });
        await tx.membership.create({ data: { shopId, id: membershipId, personId, role: 'OWNER' } });
        await audit(tx, shopId, personId, 'shop.created', 'shop', shopId, {
          tier: input.tier,
          district: input.districtLgdCode
        });
        await enqueueEvent(tx, { topic: 'shop.created', shopId, payload: { shopId } });
        return loadDetail(tx, shopId);
      });
    },

    detail: (access: ShopAccess) => withShop(db, access.shopId, (tx) => loadDetail(tx, access.shopId)),

    update(
      access: ShopAccess,
      actorPersonId: string,
      patch: {
        name?: string | undefined;
        addressLine?: string | undefined;
        pincode?: string | undefined;
        stateCode?: string | undefined;
        districtLgdCode?: number | undefined;
        tier?: ShopDetail['tier'] | undefined;
        gstStatus?: GstStatus | undefined;
        gstin?: string | null | undefined;
      }
    ): Promise<ShopDetail> {
      return withShop(db, access.shopId, (tx) => updateInTx(tx, access, actorPersonId, patch));
    },

    updateInTx,

    async setLocation(
      access: ShopAccess,
      actorPersonId: string,
      input: { lat: number; lng: number; accuracyM: number }
    ) {
      if (!isInIndia(input.lat, input.lng))
        throw badRequest('location: the pin is outside India (check latitude/longitude)');
      const accuracyM = Math.ceil(input.accuracyM);
      const h3r8 = BigInt(`0x${latLngToCell(input.lat, input.lng, 8)}`);
      return withShop(db, access.shopId, async (tx) => {
        await assertEditable(tx, access.shopId);
        const shop = await tx.shop.findUniqueOrThrow({ where: { id: access.shopId }, select: { status: true } });
        if (shop.status !== 'PENDING_VERIFICATION') {
          throw locked(
            'A verified shop cannot move its pin: the drug licence belongs to the premises. Contact support.'
          );
        }
        await tx.$executeRaw`
          UPDATE shop.shop
          SET location = ST_SetSRID(ST_MakePoint(${input.lng}, ${input.lat}), 4326)::geography,
              location_accuracy_m = ${accuracyM}, h3_r8 = ${h3r8}, updated_at = now()
          WHERE id = ${access.shopId}::uuid`;
        await audit(tx, access.shopId, actorPersonId, 'shop.location_set', 'shop', access.shopId, { accuracyM });
        return loadDetail(tx, access.shopId);
      });
    },

    async addLicence(
      access: ShopAccess,
      actorPersonId: string,
      input: {
        form: LicenceForm;
        licenceNo: string;
        issuingState: string;
        validFrom?: string | undefined;
        validTo: string;
      }
    ): Promise<ShopDetail> {
      const validTo = new Date(input.validTo);
      if (validTo <= todayUtc()) throw badRequest('validTo: this licence has already expired');
      await assertState(input.issuingState, 'issuingState');
      const id = newId();
      try {
        return await withShop(db, access.shopId, async (tx) => {
          await assertEditable(tx, access.shopId);
          await tx.drugLicence.create({
            data: {
              shopId: access.shopId,
              id,
              form: input.form,
              licenceNo: normalizeLicenceNo(input.licenceNo),
              issuingState: input.issuingState,
              validFrom: input.validFrom ? new Date(input.validFrom) : null,
              validTo
            }
          });
          await audit(tx, access.shopId, actorPersonId, 'licence.added', 'drug_licence', id, { form: input.form });
          return loadDetail(tx, access.shopId);
        });
      } catch (err) {
        if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
          // Never reveal which shop holds it.
          throw new AppError(
            409,
            ErrorCode.LICENCE_ALREADY_REGISTERED,
            'This licence is already registered on the platform. Contact support if it is yours.'
          );
        }
        throw err;
      }
    },

    async removeLicence(access: ShopAccess, actorPersonId: string, licenceId: string): Promise<ShopDetail> {
      return withShop(db, access.shopId, async (tx) => {
        await assertEditable(tx, access.shopId);
        const licence = await tx.drugLicence.findUnique({
          where: { shopId_id: { shopId: access.shopId, id: licenceId } }
        });
        if (!licence) throw notFound('Licence not found');
        if (licence.verificationStatus === 'VERIFIED')
          throw locked('A verified licence cannot be removed. Contact support.');
        await tx.drugLicence.delete({ where: { shopId_id: { shopId: access.shopId, id: licenceId } } });
        await audit(tx, access.shopId, actorPersonId, 'licence.removed', 'drug_licence', licenceId, {
          form: licence.form
        });
        return loadDetail(tx, access.shopId);
      });
    },

    async addPharmacist(
      access: ShopAccess,
      actorPersonId: string,
      input: {
        fullName: string;
        councilState: string;
        registrationNo: string;
        membershipId?: string | undefined;
        phone?: string | undefined;
      }
    ): Promise<ShopDetail> {
      await assertState(input.councilState, 'councilState');
      const person = input.phone ? await findOrCreatePerson(db, crypto, parsePhone(input.phone)) : null;
      const id = newId();
      try {
        return await withShop(db, access.shopId, async (tx) => {
          await assertEditable(tx, access.shopId);
          let membershipId = input.membershipId ?? null;
          if (membershipId) {
            const m = await tx.membership.findUnique({
              where: { shopId_id: { shopId: access.shopId, id: membershipId } }
            });
            if (!m?.active) throw badRequest('membershipId: not an active member of this shop');
          } else if (person) {
            const existing = await tx.membership.findUnique({
              where: { shopId_personId: { shopId: access.shopId, personId: person.id } }
            });
            if (existing?.active) membershipId = existing.id;
            else if (existing) {
              await tx.membership.update({
                where: { shopId_id: { shopId: access.shopId, id: existing.id } },
                data: { active: true, role: 'PHARMACIST', pinHash: null }
              });
              membershipId = existing.id;
            } else {
              membershipId = newId();
              await tx.membership.create({
                data: { shopId: access.shopId, id: membershipId, personId: person.id, role: 'PHARMACIST' }
              });
              await audit(tx, access.shopId, actorPersonId, 'staff.added', 'membership', membershipId, {
                role: 'PHARMACIST'
              });
            }
          }
          await tx.pharmacist.create({
            data: {
              shopId: access.shopId,
              id,
              fullName: input.fullName,
              councilState: input.councilState,
              registrationNo: input.registrationNo.trim().toUpperCase(),
              membershipId
            }
          });
          await audit(tx, access.shopId, actorPersonId, 'pharmacist.added', 'pharmacist', id, {
            linked: membershipId !== null
          });
          return loadDetail(tx, access.shopId);
        });
      } catch (err) {
        if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
          throw conflict('This pharmacist registration is already on record for your shop');
        }
        throw err;
      } finally {
        if (person) await guards.forgetMembership(access.shopId, person.id);
      }
    },

    async deactivatePharmacist(access: ShopAccess, actorPersonId: string, pharmacistId: string): Promise<ShopDetail> {
      const { detail, personId } = await withShop(db, access.shopId, async (tx) => {
        const p = await tx.pharmacist.findUnique({
          where: { shopId_id: { shopId: access.shopId, id: pharmacistId } },
          include: { membership: { select: { personId: true } } }
        });
        if (!p) throw notFound('Pharmacist not found');
        await tx.pharmacist.update({
          where: { shopId_id: { shopId: access.shopId, id: pharmacistId } },
          data: { active: false }
        });
        await audit(tx, access.shopId, actorPersonId, 'pharmacist.deactivated', 'pharmacist', pharmacistId);
        return { detail: await loadDetail(tx, access.shopId), personId: p.membership?.personId ?? null };
      });
      // Rx sign-off ends now, not when the membership cache expires.
      if (personId) await guards.forgetMembership(access.shopId, personId);
      return detail;
    },

    async submitForVerification(access: ShopAccess, actorPersonId: string): Promise<ShopDetail> {
      return withShop(db, access.shopId, async (tx) => {
        if (await openRequest(tx, access.shopId)) throw conflict('A verification request is already open');
        const detail = await loadDetail(tx, access.shopId);
        if (detail.onboarding.missing.length > 0) {
          throw new AppError(
            422,
            ErrorCode.ONBOARDING_INCOMPLETE,
            'Complete the shop details before asking for verification',
            {
              missing: detail.onboarding.missing
            }
          );
        }
        const pendingItems =
          detail.licences.filter((l) => l.verificationStatus === 'PENDING').length +
          detail.pharmacists.filter((p) => p.active && p.verificationStatus === 'PENDING').length;
        if (detail.status !== 'PENDING_VERIFICATION' && pendingItems === 0) throw conflict('Nothing new to verify');
        const id = newId();
        await tx.verificationRequest.create({
          data: { shopId: access.shopId, id, openShopId: access.shopId, submittedBy: actorPersonId }
        });
        await audit(tx, access.shopId, actorPersonId, 'verification.submitted', 'verification_request', id);
        await enqueueEvent(tx, {
          topic: 'shop.verification_submitted',
          shopId: access.shopId,
          payload: { shopId: access.shopId, requestId: id }
        });
        return loadDetail(tx, access.shopId);
      });
    },

    async withdrawVerification(access: ShopAccess, actorPersonId: string): Promise<ShopDetail> {
      return withShop(db, access.shopId, async (tx) => {
        const open = await openRequest(tx, access.shopId);
        if (!open) throw conflict('No verification request is open');
        const { count } = await tx.verificationRequest.updateMany({
          where: { shopId: access.shopId, id: open.id, state: { in: [...OPEN_STATES] } },
          data: { state: 'WITHDRAWN', openShopId: null, decidedAt: new Date() }
        });
        if (count !== 1) throw conflict('This request was just decided by ops');
        await audit(tx, access.shopId, actorPersonId, 'verification.withdrawn', 'verification_request', open.id);
        return loadDetail(tx, access.shopId);
      });
    }
  };
}

export type ShopService = ReturnType<typeof createShopService>;
