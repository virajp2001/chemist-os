import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { errors, jwtVerify, SignJWT } from 'jose';
import { ErrorCode } from '@chemist/contracts';
import { isUuid } from '@chemist/domain';
import { AppError, unauthenticated } from '../../shared/errors.js';

const ISSUER = 'chemist-os';
/** Audience = the chemist app. The patient app and ops console get their own audiences later. */
const AUDIENCE = 'dukaan';
const ALG = 'HS256';

export interface AccessClaims {
  personId: string;
  sessionId: string;
  tokenVersion: number;
}

export interface TokenService {
  readonly accessTtlSeconds: number;
  signAccess(claims: AccessClaims): Promise<string>;
  /** Throws 401 TOKEN_EXPIRED (refresh and retry) or 401 UNAUTHENTICATED (log in again). */
  verifyAccess(token: string): Promise<AccessClaims>;
}

export function createTokenService(secret: string, accessTtlSeconds = 15 * 60): TokenService {
  const key = new TextEncoder().encode(secret);
  return {
    accessTtlSeconds,
    signAccess: ({ personId, sessionId, tokenVersion }) =>
      new SignJWT({ sid: sessionId, tv: tokenVersion })
        .setProtectedHeader({ alg: ALG, typ: 'JWT' })
        .setIssuer(ISSUER)
        .setAudience(AUDIENCE)
        .setSubject(personId)
        .setIssuedAt()
        .setExpirationTime(`${accessTtlSeconds}s`)
        .sign(key),
    async verifyAccess(token) {
      try {
        const { payload } = await jwtVerify(token, key, {
          algorithms: [ALG],
          issuer: ISSUER,
          audience: AUDIENCE,
          requiredClaims: ['sub', 'exp', 'iat', 'sid', 'tv']
        });
        const { sub, sid, tv } = payload;
        if (!isUuid(sub ?? '') || typeof sid !== 'string' || !isUuid(sid) || !Number.isInteger(tv)) {
          throw unauthenticated('Invalid access token');
        }
        return { personId: sub!, sessionId: sid, tokenVersion: tv as number };
      } catch (err) {
        if (err instanceof errors.JWTExpired) {
          throw new AppError(401, ErrorCode.TOKEN_EXPIRED, 'Access token expired');
        }
        if (err instanceof AppError) throw err;
        throw unauthenticated('Invalid access token');
      }
    }
  };
}

// ── Refresh tokens: opaque "<sessionId>.<secret>"; only sha256(secret) is stored ──

export const sha256 = (value: string): Uint8Array<ArrayBuffer> =>
  new Uint8Array(createHash('sha256').update(value, 'utf8').digest());

export const sameHash = (a: Uint8Array | null | undefined, b: Uint8Array): boolean =>
  !!a && a.length === b.length && timingSafeEqual(a, b);

export function newRefreshSecret(): string {
  return randomBytes(32).toString('base64url');
}

export function parseRefreshToken(token: string): { sessionId: string; secret: string } | null {
  const dot = token.indexOf('.');
  if (dot < 0) return null;
  const sessionId = token.slice(0, dot);
  const secret = token.slice(dot + 1);
  return isUuid(sessionId) && /^[A-Za-z0-9_-]{43}$/.test(secret) ? { sessionId, secret } : null;
}
