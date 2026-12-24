import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { parseConfig } from '../src/config.js';

const key = () => randomBytes(32).toString('base64');
const base = {
  DATABASE_URL: 'postgresql://u:p@localhost:5432/db',
  REDIS_URL: 'redis://localhost:6379',
  AUTH_TOKEN_SECRET: randomBytes(32).toString('hex'),
  PHONE_HASH_KEY: key(),
  PII_ENCRYPTION_KEY: key()
};

describe('parseConfig', () => {
  it('applies safe defaults', () => {
    const c = parseConfig(base);
    expect(c).toMatchObject({
      NODE_ENV: 'development',
      PORT: 3001,
      LOG_LEVEL: 'info',
      CORS_ORIGINS: [],
      RATE_LIMIT_MAX: 300,
      OTP_IP_LIMIT_PER_HOUR: 60,
      OTP_VERIFY_IP_LIMIT_PER_15_MIN: 60,
      TRUST_PROXY: false,
      OTP_PROVIDER: 'dev',
      OTP_DEV_ECHO: false
    });
    expect(c.PHONE_HASH_KEY).toHaveLength(32);
  });

  it('parses CORS origins and booleans', () => {
    const c = parseConfig({ ...base, CORS_ORIGINS: ' http://a.example , ,http://b.example', TRUST_PROXY: 'true' });
    expect(c.CORS_ORIGINS).toEqual(['http://a.example', 'http://b.example']);
    expect(c.TRUST_PROXY).toBe(true);
  });

  it('lists every invalid value at once', () => {
    expect(() => parseConfig({ PORT: 'abc', LOG_LEVEL: 'loud' })).toThrow(
      /DATABASE_URL[\s\S]*PORT|PORT[\s\S]*DATABASE_URL/
    );
  });

  it('rejects a non-postgres database URL and a non-redis cache URL', () => {
    expect(() => parseConfig({ ...base, DATABASE_URL: 'mysql://u:p@h/db' })).toThrow(/postgres/);
    expect(() => parseConfig({ ...base, REDIS_URL: 'http://localhost:6379' })).toThrow(/redis/);
  });

  it('rejects keys that are not 32 bytes and a short token secret', () => {
    expect(() => parseConfig({ ...base, PHONE_HASH_KEY: randomBytes(16).toString('base64') })).toThrow(
      /PHONE_HASH_KEY must be 32 bytes/
    );
    expect(() => parseConfig({ ...base, AUTH_TOKEN_SECRET: 'short' })).toThrow(/AUTH_TOKEN_SECRET/);
  });

  describe('in production', () => {
    const prod = { ...base, NODE_ENV: 'production' };

    it('refuses wildcard CORS', () => {
      expect(() => parseConfig({ ...prod, CORS_ORIGINS: '*' })).toThrow(/not allowed/);
    });

    it('refuses the dev OTP sender and echoing codes', () => {
      expect(() => parseConfig(prod)).toThrow(/OTP_PROVIDER "dev"/);
      expect(() => parseConfig({ ...prod, OTP_DEV_ECHO: 'true' })).toThrow(/OTP_DEV_ECHO/);
    });

    it('refuses the secrets published in .env.example', () => {
      expect(() =>
        parseConfig({ ...prod, PII_ENCRYPTION_KEY: 'ZGV2LW9ubHktcGlpLWVuY3J5cHRpb24ta2V5LTMyYnk=' })
      ).toThrow(/PII_ENCRYPTION_KEY is the published example value/);
    });
  });
});
