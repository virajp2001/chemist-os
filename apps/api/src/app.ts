import { randomUUID } from 'node:crypto';
import Fastify, { type FastifyInstance } from 'fastify';
import { type Config } from './config.js';
import { registerErrorHandler } from './plugins/error-handler.js';
import { registerSecurity } from './plugins/security.js';
import { healthRoutes, type ReadinessCheck } from './modules/health/health.routes.js';

export interface AppDeps {
  /** Dependency checks for /health/ready, e.g. { database: () => pool.query('SELECT 1') }. */
  readinessChecks?: Record<string, ReadinessCheck>;
}

/** Incoming request IDs are kept only if they look safe to log and echo. */
const SAFE_REQUEST_ID = /^[A-Za-z0-9._-]{8,64}$/;

/** Fields that must never reach logs (tokens, OTPs, PINs, phone numbers, passwords). */
const REDACT_PATHS = [
  'req.headers.authorization',
  'req.headers.cookie',
  'req.body.password',
  'req.body.otp',
  'req.body.pin',
  'req.body.phone',
  'req.body.refreshToken'
];

export async function buildApp(config: Config, deps: AppDeps = {}): Promise<FastifyInstance> {
  const app = Fastify({
    logger: { level: config.LOG_LEVEL, redact: { paths: REDACT_PATHS, censor: '[redacted]' } },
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
  await registerSecurity(app, config);

  await app.register(healthRoutes, {
    prefix: '/health',
    version: config.APP_VERSION,
    checks: deps.readinessChecks ?? {}
  });

  return app;
}
