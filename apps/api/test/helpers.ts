import { type FastifyInstance } from 'fastify';
import { buildApp, type AppDeps } from '../src/app.js';
import { parseConfig, type Config } from '../src/config.js';

export const TEST_TOKEN_SECRET = 'test-token-secret-0123456789-0123456789';

export function testConfig(overrides: Record<string, string> = {}): Config {
  return parseConfig({
    NODE_ENV: 'test',
    LOG_LEVEL: 'silent',
    DATABASE_URL: 'postgresql://test:test@localhost:5432/test',
    REDIS_URL: 'redis://localhost:6379',
    AUTH_TOKEN_SECRET: TEST_TOKEN_SECRET,
    PHONE_HASH_KEY: Buffer.alloc(32, 1).toString('base64'),
    PII_ENCRYPTION_KEY: Buffer.alloc(32, 2).toString('base64'),
    CORS_ORIGINS: 'http://allowed.example',
    APP_VERSION: '1.2.3',
    ...overrides
  });
}

export function testApp(overrides: Record<string, string> = {}, deps: AppDeps = {}): Promise<FastifyInstance> {
  return buildApp(testConfig(overrides), deps);
}
