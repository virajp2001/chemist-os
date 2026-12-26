import { type FastifyBaseLogger, type FastifyRequest } from 'fastify';
import { ErrorCode, type MembershipRole } from '@chemist/contracts';
import { isUuid } from '@chemist/domain';
import { type Db } from '../../db/client.js';
import { withPerson, withShop } from '../../db/tenancy.js';
import { type Cache } from '../../infra/redis.js';
import { AppError, forbidden, unauthenticated } from '../../shared/errors.js';
import { can, type Permission } from './permissions.js';
import { type SessionService } from './session.service.js';
import { type TokenService } from './tokens.js';

export interface AuthContext {
  personId: string;
  sessionId: string;
}

export interface ShopAccess {
  shopId: string;
  membershipId: string;
  role: MembershipRole;
  /** Has an active, verified pharmacist record in this shop. */
  isPharmacist: boolean;
}

declare module 'fastify' {
  interface FastifyRequest {
    auth: AuthContext | null;
    shopAccess: ShopAccess | null;
  }
}

/** Handlers behind `authenticate` call this instead of using `req.auth!`. */
export function authOf(req: FastifyRequest): AuthContext {
  if (!req.auth) throw unauthenticated();
  return req.auth;
}

export function shopAccessOf(req: FastifyRequest): ShopAccess {
  if (!req.shopAccess) throw forbidden();
  return req.shopAccess;
}

const MEMBERSHIP_CACHE_SECONDS = 60;
export const membershipCacheKey = (shopId: string, personId: string) => `mem:{${shopId}}:${personId}`;

export interface GuardDeps {
  db: Db;
  redis: Cache;
  tokens: TokenService;
  sessions: SessionService;
  log: FastifyBaseLogger;
}

export function createAuthGuards(deps: GuardDeps) {
  const { db, redis, tokens, sessions, log } = deps;

  /** Active membership of `personId` in `shopId`, cached briefly. "none" is cached too, so probing is cheap. */
  async function membershipOf(shopId: string, personId: string): Promise<ShopAccess | null> {
    const key = membershipCacheKey(shopId, personId);
    try {
      const cached = await redis.get(key);
      if (cached === 'none') return null;
      if (cached) {
        const [membershipId, role, pharmacist] = cached.split(':');
        return { shopId, membershipId: membershipId!, role: role as MembershipRole, isPharmacist: pharmacist === '1' };
      }
    } catch (err) {
      log.warn({ err }, 'cache unavailable; reading membership from database');
    }
    const m = await withShop(db, shopId, (tx) =>
      tx.membership.findFirst({
        where: { personId, active: true },
        select: {
          id: true,
          role: true,
          pharmacists: { where: { active: true, verificationStatus: 'VERIFIED' }, select: { id: true }, take: 1 }
        }
      })
    );
    const access = m ? { shopId, membershipId: m.id, role: m.role, isPharmacist: m.pharmacists.length > 0 } : null;
    await redis
      .set(
        key,
        access ? `${access.membershipId}:${access.role}:${access.isPharmacist ? 1 : 0}` : 'none',
        'EX',
        MEMBERSHIP_CACHE_SECONDS
      )
      .catch(() => undefined);
    return access;
  }

  return {
    /** preHandler: requires a valid, unrevoked access token. Sets req.auth. */
    async authenticate(req: FastifyRequest): Promise<void> {
      const header = req.headers.authorization;
      if (!header?.startsWith('Bearer ')) throw unauthenticated();
      const claims = await tokens.verifyAccess(header.slice(7).trim());
      await sessions.assertActive(claims);
      req.auth = { personId: claims.personId, sessionId: claims.sessionId };
    },

    /**
     * preHandler (after authenticate): the caller must be an active member of the shop in the
     * `:shopId` route parameter, and hold `permission` if given. Sets req.shopAccess.
     * The same answer is given for "no such shop" and "not your shop", so shop ids cannot be probed.
     */
    requireShop(permission?: Permission) {
      return async (req: FastifyRequest): Promise<void> => {
        const auth = authOf(req);
        const shopId = (req.params as { shopId?: string }).shopId ?? '';
        const access = isUuid(shopId) ? await membershipOf(shopId, auth.personId) : null;
        if (!access) throw forbidden('You do not have access to this shop');
        if (permission && !can(access.role, permission, access.isPharmacist))
          throw forbidden('Your role does not allow this');
        req.shopAccess = access;
      };
    },

    /**
     * For routes that are not about one shop but are for shop devices only (the offline catalogue): the login must
     * be bound to `deviceId` (as for sync), and that device must be registered and not removed in a shop where the
     * caller holds `permission`. A device is registered by its first sync push or pull in the shop. Call it after the
     * route's rate limit, so a flood never reaches these queries.
     */
    async assertSyncDevice(auth: AuthContext, deviceId: string, permission: Permission): Promise<void> {
      const memberships = await withPerson(db, auth.personId, (tx) =>
        tx.membership.findMany({
          where: { personId: auth.personId, active: true },
          select: { shopId: true, role: true }
        })
      );
      const allowed = memberships.filter((m) => can(m.role, permission));
      if (allowed.length === 0) throw forbidden('Your role does not allow this');
      const session = await db.session.findUnique({ where: { id: auth.sessionId }, select: { deviceId: true } });
      const mismatch = (message: string) => new AppError(403, ErrorCode.DEVICE_MISMATCH, message);
      if (!session?.deviceId || session.deviceId !== deviceId) {
        throw mismatch('This login is not bound to that device; sign in again on the device');
      }
      for (const { shopId } of allowed) {
        const [device] = await withShop(
          db,
          shopId,
          (tx) =>
            tx.$queryRaw<{ revoked_at: Date | null }[]>`
            SELECT revoked_at FROM sync.device WHERE shop_id = ${shopId}::uuid AND id = ${deviceId}::uuid`
        );
        if (device && !device.revoked_at) return;
      }
      throw mismatch('This device is not registered for sync (or was removed); sync the shop first');
    },

    /** Call after any change to a membership so the cache never grants stale access. */
    async forgetMembership(shopId: string, personId: string): Promise<void> {
      await redis.del(membershipCacheKey(shopId, personId)).catch(() => undefined);
    }
  };
}

export type AuthGuards = ReturnType<typeof createAuthGuards>;
