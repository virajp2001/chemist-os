import { inject } from 'vitest';
import { expect } from 'vitest';
import { type FastifyInstance, type LightMyRequestResponse } from 'fastify';
import { tokenResponseSchema, type TokenResponse } from '@chemist/contracts';
import { normalizeIndianMobile } from '@chemist/domain';
import { buildApp } from '../../src/app.js';
import { type Db } from '../../src/db/client.js';
import { createRedis, type Cache } from '../../src/infra/redis.js';
import { DevOtpSender } from '../../src/modules/identity/index.js';
import { testConfig } from '../helpers.js';
import { appDb } from './fixtures.js';

export type User = TokenResponse & { phone: string; personId: string };

/** A real API (PostgreSQL + Valkey containers) plus helpers to log users in and call it. */
export async function createHarness() {
  const db: Db = appDb();
  const redis: Cache = createRedis(inject('redisUrl'));
  await redis.connect();
  const sender = new DevOtpSender();
  const app: FastifyInstance = await buildApp(
    testConfig({
      DATABASE_URL: inject('appUrl'),
      REDIS_URL: inject('redisUrl'),
      RATE_LIMIT_MAX: '100000',
      OTP_IP_LIMIT_PER_HOUR: '100000',
      OTP_VERIFY_IP_LIMIT_PER_15_MIN: '100000'
    }),
    { identity: { db, redis, otpSender: sender } }
  );

  let seq = 0;
  const newPhone = () => {
    seq += 1;
    return `8${String(process.pid % 1e4).padStart(4, '0')}${String(Date.now() % 1e2).padStart(2, '0')}${String(seq).padStart(3, '0')}`;
  };

  const call = (method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE', url: string, user?: User, payload?: object) =>
    app.inject({
      method,
      url,
      ...(payload ? { payload } : {}),
      headers: user ? { authorization: `Bearer ${user.accessToken}` } : {}
    });

  async function login(phone = newPhone(), opts: { deviceId?: string } = {}): Promise<User> {
    expect((await call('POST', '/auth/otp/request', undefined, { phone })).statusCode).toBe(200);
    const code = sender.lastCodeFor(normalizeIndianMobile(phone)!)!;
    const res = await call('POST', '/auth/otp/verify', undefined, {
      phone,
      code,
      ...(opts.deviceId ? { deviceId: opts.deviceId } : {})
    });
    expect(res.statusCode, res.body).toBe(200);
    const tokens = tokenResponseSchema.parse(res.json());
    const personId = JSON.parse(Buffer.from(tokens.accessToken.split('.')[1]!, 'base64url').toString()).sub as string;
    return { ...tokens, phone, personId };
  }

  return {
    app,
    db,
    redis,
    newPhone,
    login,
    get: (url: string, user?: User) => call('GET', url, user),
    post: (url: string, user?: User, payload?: object) => call('POST', url, user, payload),
    put: (url: string, user: User, payload: object) => call('PUT', url, user, payload),
    patch: (url: string, user: User, payload: object) => call('PATCH', url, user, payload),
    del: (url: string, user: User) => call('DELETE', url, user),
    async close() {
      await app.close();
      await redis.quit();
      await db.$disconnect();
    }
  };
}

export type Harness = Awaited<ReturnType<typeof createHarness>>;
export const json = <T = Record<string, unknown>>(res: LightMyRequestResponse) => res.json() as T;
