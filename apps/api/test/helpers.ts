import { type FastifyInstance } from 'fastify';
import { buildApp, type AppDeps } from '../src/app.js';
import { parseConfig, type Config } from '../src/config.js';

export function testConfig(overrides: Record<string, string> = {}): Config {
  return parseConfig({
    NODE_ENV: 'test',
    LOG_LEVEL: 'silent',
    DATABASE_URL: 'postgresql://test:test@localhost:5432/test',
    CORS_ORIGINS: 'http://allowed.example',
    APP_VERSION: '1.2.3',
    ...overrides
  });
}

export function testApp(overrides: Record<string, string> = {}, deps: AppDeps = {}): Promise<FastifyInstance> {
  return buildApp(testConfig(overrides), deps);
}
