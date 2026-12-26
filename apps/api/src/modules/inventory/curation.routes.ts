import { type FastifyInstance, type FastifyRequest } from 'fastify';
import { curationQueueQuerySchema, curationRejectBodySchema, proposeLinkBodySchema } from '@chemist/contracts';
import { isUuid } from '@chemist/domain';
import { notFound } from '../../shared/errors.js';
import { validate } from '../../shared/validation.js';
import { authOf, type AuthGuards } from '../identity/auth.guard.js';
import { type CurationService } from './curation.service.js';

export interface CurationRoutesOptions {
  curation: CurationService;
  guards: AuthGuards;
}

const idParam = (req: FastifyRequest): string => {
  const value = (req.params as Record<string, string | undefined>).id ?? '';
  if (!isUuid(value)) throw notFound('Curation item not found');
  return value;
};

/** Console: the catalogue team's queue of shop-local items (roles are checked in the service and by the database). */
export async function curationRoutes(app: FastifyInstance, opts: CurationRoutesOptions): Promise<void> {
  const { curation, guards } = opts;
  const signedIn = { preHandler: [guards.authenticate] };
  const me = (req: FastifyRequest) => authOf(req).personId;

  app.get('/ops/catalog/curation', signedIn, async (req) =>
    curation.list(me(req), validate(curationQueueQuerySchema, req.query))
  );

  app.post('/ops/catalog/curation/:id/propose-link', signedIn, async (req, reply) => {
    await curation.proposeLink(me(req), idParam(req), validate(proposeLinkBodySchema, req.body));
    return reply.code(204).send();
  });

  app.post('/ops/catalog/curation/:id/approve', signedIn, async (req, reply) => {
    await curation.approve(me(req), idParam(req));
    return reply.code(204).send();
  });

  app.post('/ops/catalog/curation/:id/reject', signedIn, async (req, reply) => {
    await curation.reject(me(req), idParam(req), validate(curationRejectBodySchema, req.body));
    return reply.code(204).send();
  });
}
