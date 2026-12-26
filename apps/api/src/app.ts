import { randomUUID } from 'node:crypto';
import Fastify, { type FastifyInstance } from 'fastify';
import { type Config } from './config.js';
import { registerErrorHandler } from './plugins/error-handler.js';
import { registerSecurity } from './plugins/security.js';
import { healthRoutes, type ReadinessCheck } from './modules/health/health.routes.js';
import { registerCatalog } from './modules/catalog/index.js';
import { registerIdentity, type IdentityDeps } from './modules/identity/index.js';
import { registerInventory } from './modules/inventory/index.js';
import { registerShop } from './modules/shop/index.js';
import { registerSync } from './modules/sync/index.js';

export interface AppDeps {
  /** Dependency checks for /health/ready, e.g. { database: () => pool.query('SELECT 1') }. */
  readinessChecks?: Record<string, ReadinessCheck>;
  /** Database, cache and OTP sender. Without them only health routes are served (unit tests). */
  identity?: IdentityDeps;
  /** Log destination (tests capture logs to prove secrets never reach them). */
  logStream?: { write(line: string): void };
}

/** Incoming request IDs are kept only if they look safe to log and echo. */
const SAFE_REQUEST_ID = /^[A-Za-z0-9._-]{8,64}$/;

/** Fields that must never reach logs (tokens, OTPs, PINs, phone numbers, passwords). */
const REDACT_PATHS = [
  'req.headers.authorization',
  'req.headers.cookie',
  'req.body.password',
  'req.body.otp',
  'req.body.code',
  'req.body.pin',
  'req.body.phone',
  'req.body.refreshToken'
];

export async function buildApp(config: Config, deps: AppDeps = {}): Promise<FastifyInstance> {
  const app = Fastify({
    logger: {
      level: config.LOG_LEVEL,
      redact: { paths: REDACT_PATHS, censor: '[redacted]' },
      ...(deps.logStream ? { stream: deps.logStream } : {})
    },
    trustProxy: config.TRUST_PROXY,
    bodyLimit: 1_048_576,
    genReqId: (req) => {
      const incoming = req.headers['x-request-id'];
      return typeof incoming === 'string' && SAFE_REQUEST_ID.test(incoming) ? incoming : randomUUID();
    }
  });

  app.addHook('onSend', async (req, reply) => {
    reply.header('x-request-id', req.id);
  });

  registerErrorHandler(app);
  await registerSecurity(app, config, deps.identity?.redis);

  await app.register(healthRoutes, {
    prefix: '/health',
    version: config.APP_VERSION,
    checks: deps.readinessChecks ?? {}
  });

  if (deps.identity) {
    const identity = await registerIdentity(app, config, deps.identity);
    const { shops } = await registerShop(app, { db: deps.identity.db, redis: deps.identity.redis, ...identity });
    const { catalog } = await registerCatalog(app, {
      db: deps.identity.db,
      redis: deps.identity.redis,
      guards: identity.guards
    });
    const { inventory } = await registerInventory(app, { db: deps.identity.db, catalog, guards: identity.guards });
    await registerSync(app, { db: deps.identity.db, guards: identity.guards, shops, inventory });
  }

  return app;
}
