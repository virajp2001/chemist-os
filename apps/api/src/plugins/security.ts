import { type FastifyInstance } from 'fastify';
import helmet from '@fastify/helmet';
import cors from '@fastify/cors';
import rateLimit from '@fastify/rate-limit';
import { type Config } from '../config.js';
import { type Cache } from '../infra/redis.js';

/**
 * Security headers, CORS allowlist and a global per-IP rate limit. Register before any route.
 * With a cache, limits are shared by every API instance; without one (unit tests) they are per process.
 */
export async function registerSecurity(app: FastifyInstance, config: Config, redis?: Cache): Promise<void> {
  await app.register(helmet, { global: true });

  await app.register(cors, {
    origin: config.CORS_ORIGINS.length > 0 ? config.CORS_ORIGINS : false,
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
    exposedHeaders: ['x-request-id']
  });

  // Default error builder throws { statusCode: 429 }; the central error handler maps it to RATE_LIMITED.
  await app.register(rateLimit, {
    global: true,
    max: config.RATE_LIMIT_MAX,
    timeWindow: '1 minute',
    ...(redis
      ? {
          redis,
          nameSpace: 'rl:',
          // A cache outage must not take the API down; OTP and PIN keep their own fail-closed limits.
          skipOnError: true
        }
      : {})
  });
}
