import Fastify from 'fastify';
import { env } from '@/config/env';
import { registerErrorHandler } from '@/plugins/error-handler';
import { registerAuth } from '@/plugins/auth';
import { healthRoutes } from '@/modules/health/health.routes';
import { registerV1Routes } from '@/routes';

export function buildApp() {
  const app = Fastify({
    logger: {
      level: env.LOG_LEVEL,
      redact: ['req.headers.authorization', 'req.body.password']
    }
  });

  registerErrorHandler(app);
  registerAuth(app);

  app.register(healthRoutes, { prefix: '/health' });
  app.register(registerV1Routes, { prefix: '/api/v1' });

  return app;
}
