import type { FastifyInstance } from 'fastify';
import { verifyAccessToken } from '@/shared/jwt';
import { unauthorized } from '@/shared/errors';

const PUBLIC_PREFIXES = ['/health', '/api/v1/auth/login'];

/** Verifies the bearer token on every /api/v1 request except public routes. */
export function registerAuth(app: FastifyInstance) {
  app.addHook('onRequest', async (req) => {
    const url = req.url;
    if (!url.startsWith('/api/v1')) return;
    if (PUBLIC_PREFIXES.some((p) => url.startsWith(p))) return;

    const header = req.headers.authorization;
    if (!header?.startsWith('Bearer ')) throw unauthorized('Missing bearer token');

    try {
      req.authUser = verifyAccessToken(header.slice('Bearer '.length));
    } catch {
      throw unauthorized('Invalid or expired token');
    }
  });
}
