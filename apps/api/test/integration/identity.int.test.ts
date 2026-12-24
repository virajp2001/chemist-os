import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { inject } from 'vitest';
import type pg from 'pg';
import { type FastifyInstance } from 'fastify';
import {
  ErrorCode,
  meResponseSchema,
  staffMemberSchema,
  tokenResponseSchema,
  type TokenResponse
} from '@chemist/contracts';
import { newId, normalizeIndianMobile } from '@chemist/domain';
import { buildApp } from '../../src/app.js';
import { type Db } from '../../src/db/client.js';
import { withPerson, withShop } from '../../src/db/tenancy.js';
import { createRedis, type Cache } from '../../src/infra/redis.js';
import { DevOtpSender } from '../../src/modules/identity/index.js';
import { testConfig } from '../helpers.js';
import { appDb, ownerClient } from './fixtures.js';

interface Api {
  app: FastifyInstance;
  sender: DevOtpSender;
  logs: string[];
}

let db: Db;
let redis: Cache;
let owner: pg.Client;
let api: Api;
/** Every phone, code, token and PIN used here: none may ever appear in a log line. */
const secrets = new Set<string>();

async function startApi(redisClient: Cache, overrides: Record<string, string> = {}): Promise<Api> {
  const sender = new DevOtpSender();
  const logs: string[] = [];
  const app = await buildApp(
    testConfig({
      DATABASE_URL: inject('appUrl'),
      REDIS_URL: inject('redisUrl'),
      LOG_LEVEL: 'info',
      RATE_LIMIT_MAX: '100000',
      OTP_IP_LIMIT_PER_HOUR: '100000',
      OTP_VERIFY_IP_LIMIT_PER_15_MIN: '100000',
      ...overrides
    }),
    { identity: { db, redis: redisClient, otpSender: sender }, logStream: { write: (line) => void logs.push(line) } }
  );
  return { app, sender, logs };
}

let phoneSeq = 0;
/** A fresh, valid mobile number per call (as a user might type it). */
function newPhone(): string {
  phoneSeq += 1;
  const phone = `9${String(Date.now() % 1e5).padStart(5, '0')}${String(phoneSeq).padStart(4, '0')}`;
  secrets.add(phone);
  return phone;
}

const post = (a: Api, url: string, payload?: object, token?: string) =>
  a.app.inject({
    method: 'POST',
    url,
    ...(payload ? { payload } : {}),
    headers: token ? { authorization: `Bearer ${token}` } : {}
  });
const get = (a: Api, url: string, token: string) =>
  a.app.inject({ method: 'GET', url, headers: { authorization: `Bearer ${token}` } });
const patch = (a: Api, url: string, payload: object, token: string) =>
  a.app.inject({ method: 'PATCH', url, payload, headers: { authorization: `Bearer ${token}` } });
const put = (a: Api, url: string, payload: object, token: string) =>
  a.app.inject({ method: 'PUT', url, payload, headers: { authorization: `Bearer ${token}` } });

async function clearOtpCooldowns() {
  const keys = await redis.keys('otp:*:cd');
  if (keys.length) await redis.del(...keys);
}

async function requestCode(phone: string): Promise<string> {
  const res = await post(api, '/auth/otp/request', { phone });
  expect(res.statusCode, res.body).toBe(200);
  const code = api.sender.lastCodeFor(normalizeIndianMobile(phone)!)!;
  secrets.add(code);
  return code;
}

async function login(phone = newPhone(), extra: object = {}): Promise<TokenResponse & { phone: string }> {
  const code = await requestCode(phone);
  const res = await post(api, '/auth/otp/verify', { phone, code, ...extra });
  expect(res.statusCode, res.body).toBe(200);
  const tokens = tokenResponseSchema.parse(res.json());
  secrets.add(tokens.refreshToken);
  secrets.add(tokens.accessToken);
  return { ...tokens, phone };
}

const personIdOf = (accessToken: string) =>
  JSON.parse(Buffer.from(accessToken.split('.')[1]!, 'base64url').toString()).sub as string;

/** Shop onboarding is R0-S4; here a shop is created directly with the person as OWNER. */
async function createShopOwnedBy(personId: string, name = 'Sharma Medical Store'): Promise<string> {
  const shopId = newId();
  await withShop(db, shopId, async (tx) => {
    await tx.shop.create({
      data: {
        id: shopId,
        name,
        tier: 'VILLAGE',
        addressLine: 'Main road',
        pincode: '221001',
        stateCode: 'UP',
        districtLgdCode: 170
      }
    });
    await tx.membership.create({ data: { shopId, id: newId(), personId, role: 'OWNER' } });
  });
  return shopId;
}

beforeAll(async () => {
  db = appDb();
  redis = createRedis(inject('redisUrl'));
  await redis.connect();
  owner = await ownerClient();
  api = await startApi(redis);
});

afterAll(async () => {
  await api?.app.close();
  await redis?.quit();
  await db?.$disconnect();
  await owner?.end();
});

describe('OTP login', () => {
  it('logs in with a phone number and a code, and stores the number only encrypted', async () => {
    const phone = newPhone();
    const req = await post(api, '/auth/otp/request', { phone });
    expect(req.statusCode).toBe(200);
    expect(req.json()).toEqual({ expiresInSeconds: 300, resendAfterSeconds: 30 });

    const code = api.sender.lastCodeFor(normalizeIndianMobile(phone)!)!;
    secrets.add(code);
    const res = await post(api, '/auth/otp/verify', { phone, code });
    expect(res.statusCode).toBe(200);
    const tokens = tokenResponseSchema.parse(res.json());
    secrets.add(tokens.refreshToken);
    expect(tokens.accessTokenExpiresIn).toBe(900);

    const me = meResponseSchema.parse((await get(api, '/me', tokens.accessToken)).json());
    expect(me.person.phoneMasked).toBe(`+91 ******${phone.slice(-4)}`);
    expect(me.person.preferredLang).toBe('hi');
    expect(me.memberships).toEqual([]);

    const { rows } = await owner.query('SELECT phone_hash, phone_ciphertext FROM identity.person WHERE id = $1', [
      me.person.id
    ]);
    expect(rows[0].phone_hash).toHaveLength(32);
    expect(Buffer.from(rows[0].phone_ciphertext).includes(Buffer.from(phone))).toBe(false);
  });

  it('treats every way of typing the same number as one person', async () => {
    const phone = newPhone();
    const a = await login(phone);
    await clearOtpCooldowns();
    const b = await login(`+91 ${phone.slice(0, 5)} ${phone.slice(5)}`);
    await clearOtpCooldowns();
    const c = await login(`0${phone}`);
    expect(new Set([a, b, c].map((t) => personIdOf(t.accessToken))).size).toBe(1);
  });

  it('rejects a number that is not an Indian mobile', async () => {
    const res = await post(api, '/auth/otp/request', { phone: '5123456789' });
    expect(res.statusCode).toBe(400);
    expect(res.json().code).toBe(ErrorCode.INVALID_PHONE);
  });

  it('allows 5 wrong tries, then burns the code even for the right answer', async () => {
    const phone = newPhone();
    const code = await requestCode(phone);
    const wrong = code === '000000' ? '111111' : '000000';
    const first = await post(api, '/auth/otp/verify', { phone, code: wrong });
    expect(first.statusCode).toBe(400);
    expect(first.json()).toMatchObject({ code: ErrorCode.OTP_INVALID, details: { attemptsLeft: 4 } });
    for (let i = 0; i < 4; i++) await post(api, '/auth/otp/verify', { phone, code: wrong });
    const right = await post(api, '/auth/otp/verify', { phone, code });
    expect(right.json().code).toBe(ErrorCode.OTP_EXPIRED);
  });

  it('accepts a code only once', async () => {
    const phone = newPhone();
    const code = await requestCode(phone);
    expect((await post(api, '/auth/otp/verify', { phone, code })).statusCode).toBe(200);
    expect((await post(api, '/auth/otp/verify', { phone, code })).json().code).toBe(ErrorCode.OTP_EXPIRED);
  });

  it('limits sends per phone: 30 s between codes and 3 per 15 minutes', async () => {
    const phone = newPhone();
    await requestCode(phone);
    const tooSoon = await post(api, '/auth/otp/request', { phone });
    expect(tooSoon.statusCode).toBe(429);
    expect(tooSoon.json().code).toBe(ErrorCode.RATE_LIMITED);
    expect(tooSoon.json().details.retryAfterSeconds).toBeLessThanOrEqual(30);

    await clearOtpCooldowns();
    await requestCode(phone);
    await clearOtpCooldowns();
    await requestCode(phone);
    await clearOtpCooldowns();
    const fourth = await post(api, '/auth/otp/request', { phone });
    expect(fourth.statusCode).toBe(429);
    expect(fourth.json().details.retryAfterSeconds).toBeGreaterThan(30);
  });

  it('returns the code in the response only when dev echo is switched on', async () => {
    const echo = await startApi(redis, { OTP_DEV_ECHO: 'true' });
    try {
      const phone = newPhone();
      const res = await post(echo, '/auth/otp/request', { phone });
      const { devCode } = res.json();
      secrets.add(devCode);
      expect(devCode).toMatch(/^\d{6}$/);
      expect((await post(echo, '/auth/otp/verify', { phone, code: devCode })).statusCode).toBe(200);
    } finally {
      await echo.app.close();
    }
  });
});

describe('sessions', () => {
  const refresh = (refreshToken: string, deviceId?: string) =>
    post(api, '/auth/refresh', { refreshToken, ...(deviceId ? { deviceId } : {}) });
  const expireGrace = (sessionId: string) =>
    owner.query(`UPDATE identity.session SET rotated_at = now() - interval '2 minutes' WHERE id = $1`, [sessionId]);

  it('rotates the refresh token on every refresh', async () => {
    const t0 = await login();
    const res = await refresh(t0.refreshToken);
    expect(res.statusCode).toBe(200);
    const t1 = tokenResponseSchema.parse(res.json());
    secrets.add(t1.refreshToken);
    expect(t1.refreshToken).not.toBe(t0.refreshToken);
    expect((await get(api, '/me', t1.accessToken)).statusCode).toBe(200);
  });

  it('ends the whole session when an old refresh token is reused (stolen token)', async () => {
    const t0 = await login();
    const t1 = tokenResponseSchema.parse((await refresh(t0.refreshToken)).json());
    await expireGrace(t0.refreshToken.split('.')[0]!);

    const replay = await refresh(t0.refreshToken);
    expect(replay.statusCode).toBe(401);
    expect(replay.json().code).toBe(ErrorCode.SESSION_REVOKED);
    // The legitimate holder is logged out too, and their access token stops working at once.
    expect((await refresh(t1.refreshToken)).json().code).toBe(ErrorCode.SESSION_REVOKED);
    expect((await get(api, '/me', t1.accessToken)).json().code).toBe(ErrorCode.SESSION_REVOKED);
  });

  it('survives a lost refresh response on a weak network (grace window)', async () => {
    const t0 = await login();
    expect((await refresh(t0.refreshToken)).statusCode).toBe(200); // response "lost"
    const retry = await refresh(t0.refreshToken);
    expect(retry.statusCode).toBe(200);
    const t2 = tokenResponseSchema.parse(retry.json());
    expect((await refresh(t2.refreshToken)).statusCode).toBe(200);
  });

  it('handles two refreshes at the same moment without logging the user out', async () => {
    const t0 = await login();
    const [a, b] = await Promise.all([refresh(t0.refreshToken), refresh(t0.refreshToken)]);
    expect([a.statusCode, b.statusCode]).toEqual([200, 200]);
    const latest = tokenResponseSchema.parse(b.json());
    expect((await get(api, '/me', latest.accessToken)).statusCode).toBe(200);
  });

  it('binds the session to the device it was created on', async () => {
    const deviceId = newId();
    const t = await login(newPhone(), { deviceId, deviceName: 'Redmi 12' });
    expect((await refresh(t.refreshToken, deviceId)).statusCode).toBe(200);
    const t2 = await login(newPhone(), { deviceId });
    expect((await refresh(t2.refreshToken, newId())).json().code).toBe(ErrorCode.SESSION_REVOKED);
    expect((await refresh(t2.refreshToken, deviceId)).json().code).toBe(ErrorCode.SESSION_REVOKED);
  });

  it('logs out immediately: access and refresh tokens both stop working', async () => {
    const t = await login();
    expect((await post(api, '/auth/logout', undefined, t.accessToken)).statusCode).toBe(204);
    expect((await get(api, '/me', t.accessToken)).json().code).toBe(ErrorCode.SESSION_REVOKED);
    expect((await refresh(t.refreshToken)).json().code).toBe(ErrorCode.SESSION_REVOKED);
  });

  it('logs out every device at once', async () => {
    const phone = newPhone();
    const phoneA = await login(phone);
    await clearOtpCooldowns();
    const phoneB = await login(phone);
    expect((await post(api, '/auth/logout-all', undefined, phoneA.accessToken)).statusCode).toBe(204);
    for (const t of [phoneA, phoneB]) {
      expect((await get(api, '/me', t.accessToken)).json().code).toBe(ErrorCode.SESSION_REVOKED);
      expect((await refresh(t.refreshToken)).json().code).toBe(ErrorCode.SESSION_REVOKED);
    }
    await clearOtpCooldowns();
    const again = await login(phone);
    expect((await get(api, '/me', again.accessToken)).statusCode).toBe(200);
  });

  it('rejects requests without a token or with a forged one', async () => {
    expect((await api.app.inject({ method: 'GET', url: '/me' })).json().code).toBe(ErrorCode.UNAUTHENTICATED);
    expect((await get(api, '/me', 'eyJhbGciOiJIUzI1NiJ9.e30.x')).json().code).toBe(ErrorCode.UNAUTHENTICATED);
  });
});

describe('when the cache is down', () => {
  it('keeps logged-in chemists working from PostgreSQL, but refuses to send codes', async () => {
    const t = await login();
    const loggedOut = await login();
    await post(api, '/auth/logout', undefined, loggedOut.accessToken);

    const deadCache = createRedis('redis://127.0.0.1:1');
    const degraded = await startApi(deadCache);
    try {
      expect((await get(degraded, '/me', t.accessToken)).statusCode).toBe(200);
      expect((await get(degraded, '/me', loggedOut.accessToken)).json().code).toBe(ErrorCode.SESSION_REVOKED);
      const otp = await post(degraded, '/auth/otp/request', { phone: newPhone() });
      expect(otp.statusCode).toBe(503);
      expect(otp.json().code).toBe(ErrorCode.SERVICE_UNAVAILABLE);
    } finally {
      await degraded.app.close();
      deadCache.disconnect();
    }
  });
});

describe('staff, roles and PINs', () => {
  let ownerT: TokenResponse & { phone: string };
  let shopId: string;
  let staffPhone: string;
  let staffMembershipId: string;
  let staffT: TokenResponse & { phone: string };

  beforeAll(async () => {
    ownerT = await login();
    shopId = await createShopOwnedBy(personIdOf(ownerT.accessToken));
    staffPhone = newPhone();
  });

  it('shows the shop and the role permissions in /me', async () => {
    const me = meResponseSchema.parse((await get(api, '/me', ownerT.accessToken)).json());
    expect(me.memberships).toHaveLength(1);
    expect(me.memberships[0]).toMatchObject({ shopId, role: 'OWNER', shopStatus: 'PENDING_VERIFICATION' });
    expect(me.memberships[0]!.permissions).toContain('staff.manage');
    expect(me.memberships[0]!.permissions).not.toContain('rx.signoff');
  });

  it('lets the owner add staff by phone, audited without the phone number', async () => {
    const res = await post(
      api,
      `/shops/${shopId}/staff`,
      { phone: staffPhone, role: 'STAFF', displayName: 'Ramesh' },
      ownerT.accessToken
    );
    expect(res.statusCode).toBe(201);
    const member = staffMemberSchema.parse(res.json());
    staffMembershipId = member.membershipId;
    expect(member).toMatchObject({ role: 'STAFF', active: true, hasPin: false, displayName: 'Ramesh' });
    expect(member.phoneMasked).toBe(`+91 ******${staffPhone.slice(-4)}`);

    const dup = await post(
      api,
      `/shops/${shopId}/staff`,
      { phone: `+91${staffPhone}`, role: 'PHARMACIST' },
      ownerT.accessToken
    );
    expect(dup.statusCode).toBe(409);

    const { rows } = await owner.query(
      `SELECT action, data::text AS data FROM platform.audit_log WHERE shop_id = $1 ORDER BY seq`,
      [shopId]
    );
    expect(rows.map((r) => r.action)).toEqual(['staff.added']);
    expect(rows[0].data).not.toContain(staffPhone.slice(-6));
  });

  it('gives the staff member their shop when they log in with that phone', async () => {
    staffT = await login(staffPhone);
    const me = meResponseSchema.parse((await get(api, '/me', staffT.accessToken)).json());
    expect(me.memberships.map((m) => [m.shopId, m.role])).toEqual([[shopId, 'STAFF']]);
    expect(me.person.displayName).toBe('Ramesh');
  });

  it('decides permissions on the server: staff cannot manage staff', async () => {
    const res = await get(api, `/shops/${shopId}/staff`, staffT.accessToken);
    expect(res.statusCode).toBe(403);
    expect(res.json().code).toBe(ErrorCode.FORBIDDEN);
  });

  it("gives the same answer for another owner's shop and a shop that does not exist", async () => {
    const otherOwner = await login();
    await createShopOwnedBy(personIdOf(otherOwner.accessToken), 'Other Store');
    for (const target of [shopId, newId(), 'not-a-uuid']) {
      const res = await get(api, `/shops/${target}/staff`, otherOwner.accessToken);
      expect(res.statusCode).toBe(403);
      expect(res.json().error).toBe('You do not have access to this shop');
    }
  });

  it('refuses owners changing themselves', async () => {
    const me = meResponseSchema.parse((await get(api, '/me', ownerT.accessToken)).json());
    const res = await patch(
      api,
      `/shops/${shopId}/staff/${me.memberships[0]!.membershipId}`,
      { active: false },
      ownerT.accessToken
    );
    expect(res.statusCode).toBe(409);
  });

  it('enforces PIN strength, lockout after 5 wrong tries, and stores only a hash', async () => {
    const url = `/shops/${shopId}/me/pin`;
    secrets.add('4831');

    expect((await post(api, `${url}/verify`, { pin: '4831' }, staffT.accessToken)).json().code).toBe(
      ErrorCode.PIN_NOT_SET
    );
    expect((await put(api, url, { pin: '1234' }, staffT.accessToken)).json().code).toBe(ErrorCode.PIN_TOO_WEAK);
    expect((await put(api, url, { pin: '4831' }, staffT.accessToken)).statusCode).toBe(204);
    expect((await post(api, `${url}/verify`, { pin: '4831' }, staffT.accessToken)).json()).toEqual({ verified: true });

    const wrong = await post(api, `${url}/verify`, { pin: '4832' }, staffT.accessToken);
    expect(wrong.json()).toMatchObject({ code: ErrorCode.PIN_INVALID, details: { attemptsLeft: 4 } });
    for (let i = 0; i < 4; i++) await post(api, `${url}/verify`, { pin: '4832' }, staffT.accessToken);
    const locked = await post(api, `${url}/verify`, { pin: '4831' }, staffT.accessToken);
    expect(locked.statusCode).toBe(429);
    expect(locked.json().code).toBe(ErrorCode.PIN_LOCKED);

    const { rows } = await owner.query('SELECT pin_hash FROM identity.shop_membership WHERE id = $1', [
      staffMembershipId
    ]);
    expect(rows[0].pin_hash).toMatch(/^scrypt\$/);
    expect(rows[0].pin_hash).not.toContain('4831');
  });

  it('cuts off a deactivated member at once, despite the membership cache', async () => {
    expect((await put(api, `/shops/${shopId}/me/pin`, { pin: '7295' }, staffT.accessToken)).statusCode).toBe(204);

    const off = await patch(api, `/shops/${shopId}/staff/${staffMembershipId}`, { active: false }, ownerT.accessToken);
    expect(off.statusCode).toBe(200);
    expect(off.json().active).toBe(false);
    expect((await put(api, `/shops/${shopId}/me/pin`, { pin: '7295' }, staffT.accessToken)).statusCode).toBe(403);
    const me = meResponseSchema.parse((await get(api, '/me', staffT.accessToken)).json());
    expect(me.memberships).toEqual([]);
  });
});

describe('row-level security for the logged-in person', () => {
  it('lets a person read only their own memberships and shops, and never write through that access', async () => {
    const t = await login();
    const personId = personIdOf(t.accessToken);
    const mine = await createShopOwnedBy(personId, 'Mine');
    const stranger = await login();
    const theirs = await createShopOwnedBy(personIdOf(stranger.accessToken), 'Theirs');

    await withPerson(db, personId, async (tx) => {
      expect((await tx.shop.findMany()).map((s) => s.id)).toEqual([mine]);
      expect(await tx.shop.findUnique({ where: { id: theirs } })).toBeNull();
      expect((await tx.membership.findMany()).every((m) => m.personId === personId)).toBe(true);
      expect((await tx.shop.updateMany({ where: { id: mine }, data: { name: 'Renamed' } })).count).toBe(0);
    });
  });
});

describe('logs', () => {
  it('never contain a phone number, login code, token or PIN', () => {
    const all = api.logs.join('\n');
    expect(api.logs.length).toBeGreaterThan(10);
    for (const s of secrets) {
      // Numeric secrets (codes, phones) must stand alone: a 6-digit code can occur by chance inside a
      // 13-digit epoch timestamp, which is not a leak.
      const leaked = /^\d+$/.test(s) ? new RegExp(`(?<!\\d)${s}(?!\\d)`).test(all) : all.includes(s);
      expect(leaked, `log leaked a secret ending in ${s.slice(-3)}`).toBe(false);
    }
  });
});
