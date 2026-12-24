import { type FastifyInstance } from 'fastify';
import { SYNC_LIMITS, syncPullQuerySchema, syncPushBodySchema } from '@chemist/contracts';
import { validate } from '../../shared/validation.js';
import { authOf, shopAccessOf, type AuthGuards } from '../identity/auth.guard.js';
import { type SyncService } from './sync.service.js';

export interface SyncRoutesOptions {
  sync: SyncService;
  guards: AuthGuards;
}

/** Room for a full batch of maximum-size ops plus JSON overhead. */
const PUSH_BODY_LIMIT = SYNC_LIMITS.maxOpsPerPush * SYNC_LIMITS.maxPayloadBytes + 256 * 1024;

export async function syncRoutes(app: FastifyInstance, opts: SyncRoutesOptions): Promise<void> {
  const { sync, guards } = opts;
  // Checked on request, before the (large) body is read: strangers never get a body parsed.
  const onRequest = [guards.authenticate, guards.requireShop('sync.use')];

  app.post('/shops/:shopId/sync/push', { onRequest, bodyLimit: PUSH_BODY_LIMIT }, async (req) =>
    sync.push(authOf(req), shopAccessOf(req), validate(syncPushBodySchema, req.body))
  );

  app.get('/shops/:shopId/sync/pull', { onRequest }, async (req, reply) => {
    reply.header('cache-control', 'no-store');
    return sync.pull(authOf(req), shopAccessOf(req), validate(syncPullQuerySchema, req.query));
  });
}
