import { type FastifyBaseLogger } from 'fastify';
import { ErrorCode, type TokenResponse } from '@chemist/contracts';
import { newId, type IndianMobile } from '@chemist/domain';
import { type Db } from '../../db/client.js';
import { type Cache } from '../../infra/redis.js';
import { AppError, forbidden } from '../../shared/errors.js';
import { type PiiCrypto } from '../../shared/pii-crypto.js';
import {
  createSession,
  findOrCreatePerson,
  getPerson,
  getSession,
  revokeAllSessions,
  revokeSession,
  rotateSession
} from './identity.repo.js';
import {
  newRefreshSecret,
  parseRefreshToken,
  sameHash,
  sha256,
  type AccessClaims,
  type TokenService
} from './tokens.js';

const DAY_MS = 24 * 60 * 60 * 1000;
export const SESSION_RULES = {
  /** A device unused for this long must log in again. Each refresh slides it forward. */
  idleDays: 30,
  /** Hard cap from first login, however often the device refreshes. */
  absoluteDays: 365,
  /**
   * On a weak village network the refresh response can be lost after the server rotated.
   * The previous token is accepted for this long after a rotation instead of logging the user out.
   * Any older token, or the previous one after this window, counts as reuse and revokes the session.
   */
  graceSeconds: 60,
  /** How long cached token versions live in the cache. */
  tokenVersionCacheSeconds: 300
} as const;

export interface DeviceInfo {
  deviceId?: string | undefined;
  deviceName?: string | undefined;
  userAgent?: string | undefined;
}

export interface SessionServiceDeps {
  db: Db;
  redis: Cache;
  crypto: PiiCrypto;
  tokens: TokenService;
  log: FastifyBaseLogger;
}

const revokedKey = (sessionId: string) => `sess:${sessionId}:revoked`;
const tokenVersionKey = (personId: string) => `tv:${personId}`;
const sessionRevoked = (message = 'Session ended, log in again') =>
  new AppError(401, ErrorCode.SESSION_REVOKED, message);

export function createSessionService(deps: SessionServiceDeps) {
  const { db, redis, tokens, log } = deps;

  async function issue(personId: string, sessionId: string, tokenVersion: number, secret: string, expiresAt: Date) {
    const response: TokenResponse = {
      accessToken: await tokens.signAccess({ personId, sessionId, tokenVersion }),
      accessTokenExpiresIn: tokens.accessTtlSeconds,
      refreshToken: `${sessionId}.${secret}`,
      refreshTokenExpiresAt: expiresAt.toISOString()
    };
    return response;
  }

  /** Best effort: the database is the source of truth, the cache only makes revocation instant. */
  async function cacheSet(key: string, value: string, ttlSeconds: number) {
    try {
      await redis.set(key, value, 'EX', ttlSeconds);
    } catch (err) {
      log.warn({ err, key: key.split(':')[0] }, 'cache write failed');
    }
  }

  async function revokeWithCache(sessionId: string, reason: string) {
    await revokeSession(db, sessionId, reason);
    await cacheSet(revokedKey(sessionId), reason, tokens.accessTtlSeconds);
  }

  return {
    async login(phone: IndianMobile, device: DeviceInfo): Promise<TokenResponse> {
      const person = await findOrCreatePerson(db, deps.crypto, phone);
      if (person.status !== 'ACTIVE') throw forbidden('This account is not active');
      const sessionId = newId();
      const secret = newRefreshSecret();
      const expiresAt = new Date(Date.now() + SESSION_RULES.idleDays * DAY_MS);
      await createSession(db, {
        id: sessionId,
        personId: person.id,
        refreshHash: sha256(secret),
        expiresAt,
        ...device
      });
      return issue(person.id, sessionId, person.tokenVersion, secret, expiresAt);
    },

    refresh: async function refresh(
      refreshToken: string,
      deviceId: string | undefined,
      attempt = 0
    ): Promise<TokenResponse> {
      const parsed = parseRefreshToken(refreshToken);
      if (!parsed) throw sessionRevoked('Invalid refresh token');
      const session = await getSession(db, parsed.sessionId);
      const now = Date.now();
      if (!session || session.revokedAt || session.expiresAt.getTime() <= now) throw sessionRevoked();

      if (session.deviceId && deviceId !== session.deviceId) {
        await revokeWithCache(session.id, 'device_mismatch');
        throw sessionRevoked();
      }
      const person = await getPerson(db, session.personId);
      if (!person || person.status !== 'ACTIVE') {
        await revokeWithCache(session.id, 'person_inactive');
        throw sessionRevoked();
      }

      const presented = sha256(parsed.secret);
      const isCurrent = sameHash(session.refreshHash, presented);
      const inGrace =
        !isCurrent &&
        sameHash(session.prevRefreshHash, presented) &&
        !!session.rotatedAt &&
        now - session.rotatedAt.getTime() <= SESSION_RULES.graceSeconds * 1000;

      if (!isCurrent && !inGrace) {
        // A token we already replaced came back: it was copied. End the session for everyone holding it.
        await revokeWithCache(session.id, 'refresh_reuse');
        log.warn({ sessionId: session.id }, 'refresh token reuse detected; session revoked');
        throw sessionRevoked();
      }

      const secret = newRefreshSecret();
      const expiresAt = new Date(
        Math.min(
          now + SESSION_RULES.idleDays * DAY_MS,
          session.createdAt.getTime() + SESSION_RULES.absoluteDays * DAY_MS
        )
      );
      const rotated = await rotateSession(db, session.id, session.refreshHash, {
        refreshHash: sha256(secret),
        // In grace, the token handed out by the lost response becomes the accepted "previous" one.
        prevRefreshHash: isCurrent ? presented : session.refreshHash,
        expiresAt
      });
      if (!rotated) {
        // A concurrent refresh rotated first; re-evaluate once against the new state.
        if (attempt === 0) return refresh(refreshToken, deviceId, 1);
        throw sessionRevoked();
      }
      return issue(person.id, session.id, person.tokenVersion, secret, expiresAt);
    },

    async logout(sessionId: string): Promise<void> {
      await revokeWithCache(sessionId, 'logout');
    },

    async logoutAll(personId: string): Promise<void> {
      const tokenVersion = await revokeAllSessions(db, personId, 'logout_all');
      await cacheSet(tokenVersionKey(personId), String(tokenVersion), SESSION_RULES.tokenVersionCacheSeconds);
    },

    /**
     * Is this (signature-valid) access token still allowed? Checks session revocation and
     * token_version in the cache; falls back to PostgreSQL if the cache is unreachable, so a cache
     * outage slows requests down instead of locking every chemist out.
     */
    async assertActive(claims: AccessClaims): Promise<void> {
      let revoked: unknown;
      let cachedVersion: string | null = null;
      let cacheOk = true;
      try {
        const res = await redis
          .pipeline()
          .exists(revokedKey(claims.sessionId))
          .get(tokenVersionKey(claims.personId))
          .exec();
        if (!res || res.some(([err]) => err)) throw new Error('pipeline failed');
        revoked = res[0]![1];
        cachedVersion = res[1]![1] as string | null;
      } catch (err) {
        cacheOk = false;
        log.warn({ err }, 'cache unavailable; checking session in database');
      }

      if (cacheOk && revoked === 1) throw sessionRevoked();
      if (!cacheOk) {
        const session = await getSession(db, claims.sessionId);
        if (!session || session.revokedAt) throw sessionRevoked();
      }

      let version = cachedVersion === null ? null : Number(cachedVersion);
      if (version === null) {
        const person = await getPerson(db, claims.personId);
        if (!person || person.status !== 'ACTIVE') throw sessionRevoked();
        version = person.tokenVersion;
        if (cacheOk)
          await cacheSet(tokenVersionKey(claims.personId), String(version), SESSION_RULES.tokenVersionCacheSeconds);
      }
      if (version !== claims.tokenVersion) throw sessionRevoked();
    },

    /** For blocking an account (ops) or other out-of-band changes: forget the cached version. */
    async forgetTokenVersion(personId: string): Promise<void> {
      await redis.del(tokenVersionKey(personId)).catch(() => undefined);
    }
  };
}

export type SessionService = ReturnType<typeof createSessionService>;
