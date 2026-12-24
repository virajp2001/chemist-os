import { type FastifyBaseLogger } from 'fastify';
import { ErrorCode, type MeResponse, type StaffMember } from '@chemist/contracts';
import { maskPhone, newId } from '@chemist/domain';
import { appendAudit } from '../../db/audit.js';
import { type Db } from '../../db/client.js';
import { withPerson, withShop } from '../../db/tenancy.js';
import { type Cache } from '../../infra/redis.js';
import { AppError, conflict, forbidden, notFound } from '../../shared/errors.js';
import { hashPin, isWeakPin, verifyPin } from '../../shared/pin.js';
import { type PiiCrypto } from '../../shared/pii-crypto.js';
import { type AuthGuards, type ShopAccess } from './auth.guard.js';
import { findOrCreatePerson, getPerson } from './identity.repo.js';
import { parsePhone } from './otp.service.js';
import { permissionsOf } from './permissions.js';

export const PIN_RULES = { maxWrongAttempts: 5, lockSeconds: 15 * 60 } as const;

export interface StaffServiceDeps {
  db: Db;
  redis: Cache;
  crypto: PiiCrypto;
  guards: AuthGuards;
  log: FastifyBaseLogger;
}

type Role = 'PHARMACIST' | 'STAFF';

export function createStaffService(deps: StaffServiceDeps) {
  const { db, redis, crypto, guards } = deps;
  const phoneMasked = (ciphertext: Uint8Array) => maskPhone(crypto.decrypt(ciphertext));
  const pinFailKey = (a: ShopAccess) => `pin:{${a.shopId}}:${a.membershipId}:fails`;

  const toStaff = (m: {
    id: string;
    personId: string;
    role: StaffMember['role'];
    active: boolean;
    pinHash: string | null;
    person: { displayName: string | null; phoneCiphertext: Uint8Array };
  }): StaffMember => ({
    membershipId: m.id,
    personId: m.personId,
    displayName: m.person.displayName,
    phoneMasked: phoneMasked(m.person.phoneCiphertext),
    role: m.role,
    active: m.active,
    hasPin: m.pinHash !== null
  });

  return {
    async me(personId: string): Promise<MeResponse> {
      return withPerson(db, personId, async (tx) => {
        const person = await getPerson(tx, personId);
        if (!person) throw notFound('Person not found');
        const memberships = await tx.membership.findMany({
          where: { personId, active: true },
          include: {
            shop: { select: { name: true, status: true } },
            pharmacists: { where: { active: true, verificationStatus: 'VERIFIED' }, select: { id: true }, take: 1 }
          },
          orderBy: { shop: { name: 'asc' } }
        });
        return {
          person: {
            id: person.id,
            displayName: person.displayName,
            preferredLang: person.preferredLang,
            phoneMasked: phoneMasked(person.phoneCiphertext)
          },
          memberships: memberships.map((m) => ({
            shopId: m.shopId,
            shopName: m.shop.name,
            shopStatus: m.shop.status,
            membershipId: m.id,
            role: m.role,
            hasPin: m.pinHash !== null,
            permissions: permissionsOf(m.role, m.pharmacists.length > 0)
          }))
        };
      });
    },

    async updateMe(personId: string, patch: { displayName?: string | undefined; preferredLang?: string | undefined }) {
      await db.person.update({
        where: { id: personId },
        data: {
          ...(patch.displayName === undefined ? {} : { displayName: patch.displayName }),
          ...(patch.preferredLang === undefined ? {} : { preferredLang: patch.preferredLang })
        }
      });
    },

    async list(access: ShopAccess): Promise<StaffMember[]> {
      const rows = await withShop(db, access.shopId, (tx) =>
        tx.membership.findMany({
          include: { person: { select: { displayName: true, phoneCiphertext: true } } },
          orderBy: [{ active: 'desc' }, { createdAt: 'asc' }]
        })
      );
      return rows.map(toStaff);
    },

    async add(
      access: ShopAccess,
      actorPersonId: string,
      input: { phone: string; role: Role; displayName?: string | undefined }
    ): Promise<StaffMember> {
      const phone = parsePhone(input.phone);
      const person = await findOrCreatePerson(db, crypto, phone);
      if (input.displayName && !person.displayName) {
        await db.person.update({ where: { id: person.id }, data: { displayName: input.displayName } });
      }
      const member = await withShop(db, access.shopId, async (tx) => {
        const existing = await tx.membership.findUnique({
          where: { shopId_personId: { shopId: access.shopId, personId: person.id } }
        });
        if (existing?.active) throw conflict('This person is already in your shop');
        const row = existing
          ? await tx.membership.update({
              where: { shopId_id: { shopId: access.shopId, id: existing.id } },
              data: { role: input.role, active: true, pinHash: null },
              include: { person: { select: { displayName: true, phoneCiphertext: true } } }
            })
          : await tx.membership.create({
              data: { shopId: access.shopId, id: newId(), personId: person.id, role: input.role },
              include: { person: { select: { displayName: true, phoneCiphertext: true } } }
            });
        await appendAudit(tx, access.shopId, {
          action: existing ? 'staff.readded' : 'staff.added',
          entityType: 'membership',
          entityId: row.id,
          actorPersonId,
          data: { role: input.role }
        });
        return row;
      });
      await guards.forgetMembership(access.shopId, person.id);
      return toStaff(member);
    },

    async update(
      access: ShopAccess,
      actorPersonId: string,
      membershipId: string,
      patch: { role?: Role | undefined; active?: boolean | undefined; resetPin?: true | undefined }
    ): Promise<StaffMember> {
      const member = await withShop(db, access.shopId, async (tx) => {
        const m = await tx.membership.findUnique({ where: { shopId_id: { shopId: access.shopId, id: membershipId } } });
        if (!m) throw notFound('Staff member not found');
        if (m.personId === actorPersonId) throw conflict('You cannot change your own role or access');
        if (m.role === 'OWNER') throw forbidden('Owners are changed through shop ownership, not staff settings');
        const row = await tx.membership.update({
          where: { shopId_id: { shopId: access.shopId, id: membershipId } },
          data: {
            ...(patch.role ? { role: patch.role } : {}),
            ...(patch.active === undefined ? {} : { active: patch.active }),
            ...(patch.resetPin ? { pinHash: null } : {})
          },
          include: { person: { select: { displayName: true, phoneCiphertext: true } } }
        });
        await appendAudit(tx, access.shopId, {
          action: 'staff.updated',
          entityType: 'membership',
          entityId: membershipId,
          actorPersonId,
          data: {
            ...(patch.role ? { role: patch.role } : {}),
            ...(patch.active === undefined ? {} : { active: patch.active }),
            ...(patch.resetPin ? { pinReset: true } : {})
          }
        });
        return row;
      });
      await guards.forgetMembership(access.shopId, member.personId);
      return toStaff(member);
    },

    async setPin(access: ShopAccess, actorPersonId: string, pin: string): Promise<void> {
      if (isWeakPin(pin)) throw new AppError(400, ErrorCode.PIN_TOO_WEAK, 'Choose a PIN that is harder to guess');
      const pinHash = await hashPin(pin);
      await withShop(db, access.shopId, async (tx) => {
        await tx.membership.update({
          where: { shopId_id: { shopId: access.shopId, id: access.membershipId } },
          data: { pinHash }
        });
        await appendAudit(tx, access.shopId, {
          action: 'pin.set',
          entityType: 'membership',
          entityId: access.membershipId,
          actorPersonId
        });
      });
      await redis.del(pinFailKey(access)).catch(() => undefined);
    },

    /**
     * Check the member's own PIN. After 5 wrong tries the PIN is locked for 15 minutes.
     * Fails closed: without the attempt counter there is no lockout, so the check is refused.
     */
    async verifyPin(access: ShopAccess, pin: string): Promise<void> {
      const key = pinFailKey(access);
      let fails: number;
      try {
        fails = Number((await redis.get(key)) ?? '0');
      } catch {
        throw new AppError(503, ErrorCode.SERVICE_UNAVAILABLE, 'PIN check is temporarily unavailable');
      }
      if (fails >= PIN_RULES.maxWrongAttempts) {
        const ttl = await redis.ttl(key).catch(() => PIN_RULES.lockSeconds);
        throw new AppError(429, ErrorCode.PIN_LOCKED, 'Too many wrong PINs, try again later', {
          retryAfterSeconds: Math.max(ttl, 1)
        });
      }
      const m = await withShop(db, access.shopId, (tx) =>
        tx.membership.findUnique({
          where: { shopId_id: { shopId: access.shopId, id: access.membershipId } },
          select: { pinHash: true }
        })
      );
      if (!m?.pinHash) throw new AppError(400, ErrorCode.PIN_NOT_SET, 'Set a PIN first');
      if (await verifyPin(pin, m.pinHash)) {
        await redis.del(key).catch(() => undefined);
        return;
      }
      let count: number;
      try {
        const res = await redis.multi().incr(key).expire(key, PIN_RULES.lockSeconds, 'NX').exec();
        count = Number(res?.[0]?.[1] ?? PIN_RULES.maxWrongAttempts);
      } catch {
        throw new AppError(503, ErrorCode.SERVICE_UNAVAILABLE, 'PIN check is temporarily unavailable');
      }
      throw new AppError(400, ErrorCode.PIN_INVALID, 'Wrong PIN', {
        attemptsLeft: Math.max(PIN_RULES.maxWrongAttempts - count, 0)
      });
    }
  };
}

export type StaffService = ReturnType<typeof createStaffService>;
