import { describe, expect, it } from 'vitest';
import { parseConfig } from '../src/config.js';

const base = { DATABASE_URL: 'postgresql://u:p@localhost:5432/db' };

describe('parseConfig', () => {
  it('applies safe defaults', () => {
    const c = parseConfig(base);
    expect(c).toMatchObject({
      NODE_ENV: 'development',
      PORT: 3001,
      LOG_LEVEL: 'info',
      CORS_ORIGINS: [],
      RATE_LIMIT_MAX: 300,
      TRUST_PROXY: false
    });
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

  it('rejects a non-postgres database URL', () => {
    expect(() => parseConfig({ DATABASE_URL: 'mysql://u:p@h/db' })).toThrow(/postgres/);
  });

  it('refuses wildcard CORS in production', () => {
    expect(() => parseConfig({ ...base, NODE_ENV: 'production', CORS_ORIGINS: '*' })).toThrow(/not allowed/);
  });
});
