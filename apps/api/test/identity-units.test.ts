import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { SignJWT } from 'jose';
import { ErrorCode } from '@chemist/contracts';
import { newId } from '@chemist/domain';
import { createPiiCrypto } from '../src/shared/pii-crypto.js';
import { hashPin, isWeakPin, verifyPin } from '../src/shared/pin.js';
import { can, permissionsOf } from '../src/modules/identity/permissions.js';
import { createTokenService, newRefreshSecret, parseRefreshToken } from '../src/modules/identity/tokens.js';
import { TEST_TOKEN_SECRET } from './helpers.js';

describe('PII crypto', () => {
  const crypto = createPiiCrypto({ blindIndexKey: randomBytes(32), encryptionKey: randomBytes(32) });

  it('round-trips, and never produces the same ciphertext twice', () => {
    const a = crypto.encrypt('+919876543210');
    const b = crypto.encrypt('+919876543210');
    expect(Buffer.from(a).equals(Buffer.from(b))).toBe(false);
    expect(crypto.decrypt(a)).toBe('+919876543210');
    expect(Buffer.from(a).includes(Buffer.from('9876543210'))).toBe(false);
  });

  it('detects tampering and refuses data encrypted under another key', () => {
    const envelope = crypto.encrypt('+919876543210');
    envelope[envelope.length - 1]! ^= 1;
    expect(() => crypto.decrypt(envelope)).toThrow();
    const other = createPiiCrypto({ blindIndexKey: randomBytes(32), encryptionKey: randomBytes(32) });
    expect(() => other.decrypt(crypto.encrypt('x'))).toThrow();
  });

  it('gives a stable blind index that differs per key', () => {
    const other = createPiiCrypto({ blindIndexKey: randomBytes(32), encryptionKey: randomBytes(32) });
    expect(crypto.blindIndex('+919876543210')).toEqual(crypto.blindIndex('+919876543210'));
    expect(crypto.blindIndex('+919876543210')).not.toEqual(other.blindIndex('+919876543210'));
  });
});

describe('PIN', () => {
  it.each(['0000', '1111', '1234', '4321', '123456', '987654', '1212', '2580'])('rejects the weak PIN %s', (pin) => {
    expect(isWeakPin(pin)).toBe(true);
  });

  it.each(['4831', '7295', '503817'])('accepts %s', (pin) => {
    expect(isWeakPin(pin)).toBe(false);
  });

  it('hashes with a salt and verifies only the right PIN', async () => {
    const h1 = await hashPin('4831');
    const h2 = await hashPin('4831');
    expect(h1).not.toBe(h2);
    expect(h1.startsWith('scrypt$')).toBe(true);
    expect(await verifyPin('4831', h1)).toBe(true);
    expect(await verifyPin('4832', h1)).toBe(false);
    expect(await verifyPin('4831', 'garbage')).toBe(false);
  });
});

describe('permissions', () => {
  it('grants Rx sign-off only from a verified pharmacist registration, never from a role', () => {
    expect(can('PHARMACIST', 'rx.signoff')).toBe(false);
    expect(can('OWNER', 'rx.signoff')).toBe(false);
    expect(can('PHARMACIST', 'rx.signoff', true)).toBe(true);
    // Village owner who is the registered pharmacist:
    expect(can('OWNER', 'rx.signoff', true)).toBe(true);
    expect(permissionsOf('OWNER', true)).toContain('staff.manage');
  });

  it('lets only the owner manage staff', () => {
    expect(can('OWNER', 'staff.manage')).toBe(true);
    expect(can('PHARMACIST', 'staff.manage')).toBe(false);
    expect(can('STAFF', 'staff.manage')).toBe(false);
  });

  it('gives the field agent onboarding only', () => {
    expect(permissionsOf('AGENT_TEMP')).toEqual(['shop.view', 'shop.onboard']);
  });

  it('lets every counter role bill', () => {
    for (const role of ['OWNER', 'PHARMACIST', 'STAFF'] as const) expect(can(role, 'billing.create')).toBe(true);
  });
});

describe('access tokens', () => {
  const tokens = createTokenService(TEST_TOKEN_SECRET);
  const claims = { personId: newId(), sessionId: newId(), tokenVersion: 3 };
  const key = new TextEncoder().encode(TEST_TOKEN_SECRET);

  it('round-trips the claims', async () => {
    expect(await tokens.verifyAccess(await tokens.signAccess(claims))).toEqual(claims);
  });

  it('says TOKEN_EXPIRED for an expired token, so the app refreshes instead of logging out', async () => {
    const shortLived = createTokenService(TEST_TOKEN_SECRET, 1);
    const token = await new SignJWT({ sid: claims.sessionId, tv: 0 })
      .setProtectedHeader({ alg: 'HS256' })
      .setIssuer('chemist-os')
      .setAudience('dukaan')
      .setSubject(claims.personId)
      .setIssuedAt(Math.floor(Date.now() / 1000) - 120)
      .setExpirationTime(Math.floor(Date.now() / 1000) - 60)
      .sign(key);
    await expect(shortLived.verifyAccess(token)).rejects.toMatchObject({
      statusCode: 401,
      code: ErrorCode.TOKEN_EXPIRED
    });
  });

  it.each([
    ['another secret', () => createTokenService('x'.repeat(40)).signAccess(claims)],
    [
      'another audience',
      () =>
        new SignJWT({ sid: claims.sessionId, tv: 0 })
          .setProtectedHeader({ alg: 'HS256' })
          .setIssuer('chemist-os')
          .setAudience('bazaar')
          .setSubject(claims.personId)
          .setIssuedAt()
          .setExpirationTime('5m')
          .sign(key)
    ],
    [
      'an unsigned token',
      async () => {
        const enc = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
        return `${enc({ alg: 'none' })}.${enc({ sub: claims.personId, sid: claims.sessionId, tv: 0, aud: 'dukaan', iss: 'chemist-os' })}.`;
      }
    ],
    ['garbage', async () => 'not-a-token']
  ])('rejects %s as UNAUTHENTICATED', async (_label, make) => {
    await expect(tokens.verifyAccess(await make())).rejects.toMatchObject({
      statusCode: 401,
      code: ErrorCode.UNAUTHENTICATED
    });
  });
});

describe('refresh token format', () => {
  it('parses "<sessionId>.<secret>" and rejects anything else', () => {
    const sessionId = newId();
    const secret = newRefreshSecret();
    expect(parseRefreshToken(`${sessionId}.${secret}`)).toEqual({ sessionId, secret });
    expect(parseRefreshToken(secret)).toBeNull();
    expect(parseRefreshToken(`not-a-uuid.${secret}`)).toBeNull();
    expect(parseRefreshToken(`${sessionId}.short`)).toBeNull();
  });
});
