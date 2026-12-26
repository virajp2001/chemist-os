import { type FastifyInstance, type FastifyRequest } from 'fastify';
import { z } from 'zod';
import {
  brandDetailQuerySchema,
  catalogSearchQuerySchema,
  decisionBodySchema,
  engageKillSwitchBodySchema,
  offlineCatalogQuerySchema,
  proposeAssignmentBodySchema,
  proposePolicyBodySchema
} from '@chemist/contracts';
import { isUuid } from '@chemist/domain';
import { notFound } from '../../shared/errors.js';
import { validate } from '../../shared/validation.js';
import { authOf, type AuthGuards } from '../identity/auth.guard.js';
import { type CatalogService } from './catalog.service.js';
import { type RegulatoryService } from './regulatory.service.js';

export interface CatalogRoutesOptions {
  catalog: CatalogService;
  regulatory: RegulatoryService;
  guards: AuthGuards;
}

const idParam = (req: FastifyRequest, what: string): string => {
  const value = (req.params as Record<string, string | undefined>).id ?? '';
  if (!isUuid(value)) throw notFound(`${what} not found`);
  return value;
};

const listQuerySchema = z.object({
  state: z.enum(['PROPOSED', 'APPROVED', 'REJECTED']).default('PROPOSED')
});

export async function catalogRoutes(app: FastifyInstance, opts: CatalogRoutesOptions): Promise<void> {
  const { catalog, regulatory, guards } = opts;
  const signedIn = { preHandler: [guards.authenticate] };
  const me = (req: FastifyRequest) => authOf(req).personId;

  // ── Catalog (read-only for every signed-in user) ──
  app.get('/catalog/search', signedIn, async (req) => {
    const { q, limit } = validate(catalogSearchQuerySchema, req.query);
    return { items: await catalog.search(me(req), q, limit) };
  });

  app.get('/catalog/brands/:id', signedIn, async (req) => {
    const { state } = validate(brandDetailQuerySchema, req.query);
    return catalog.brand(idParam(req, 'Medicine'), state);
  });

  /**
   * The device's offline catalogue, page by page: registered sync devices only. Order matters: the per-person
   * limits (cache only) run first, then validation, then the device check (database), then the page.
   */
  app.get('/catalog/offline', signedIn, async (req, reply) => {
    await catalog.offlineRateLimit(me(req));
    const query = validate(offlineCatalogQuerySchema, req.query);
    await guards.assertSyncDevice(authOf(req), query.deviceId, 'sync.use');
    reply.header('cache-control', 'private, no-store');
    return catalog.offlinePage(query);
  });

  /** Channel rules and active kill switches for devices to evaluate offline. Conditional GET via ETag. */
  app.get('/regulatory/snapshot', signedIn, async (req, reply) => {
    const { body, etag } = await catalog.snapshot();
    reply.header('etag', etag).header('cache-control', 'private, no-cache');
    if (req.headers['if-none-match'] === etag) return reply.code(304).send();
    return body;
  });

  // ── Ops: maker-checker for legal data (roles are checked in the service and again by the database) ──
  app.get('/ops/regulatory/assignments', signedIn, async (req) => ({
    items: await regulatory.listAssignments(me(req), validate(listQuerySchema, req.query).state)
  }));

  app.post('/ops/regulatory/assignments', signedIn, async (req, reply) =>
    reply.code(201).send(await regulatory.proposeAssignment(me(req), validate(proposeAssignmentBodySchema, req.body)))
  );

  app.post('/ops/regulatory/assignments/:id/decision', signedIn, async (req, reply) => {
    await regulatory.decideAssignment(me(req), idParam(req, 'Proposal'), validate(decisionBodySchema, req.body));
    return reply.code(204).send();
  });

  app.get('/ops/regulatory/policies', signedIn, async (req) => ({
    items: await regulatory.listPolicies(me(req), validate(listQuerySchema, req.query).state)
  }));

  app.post('/ops/regulatory/policies', signedIn, async (req, reply) =>
    reply.code(201).send(await regulatory.proposePolicy(me(req), validate(proposePolicyBodySchema, req.body)))
  );

  app.post('/ops/regulatory/policies/:id/decision', signedIn, async (req, reply) => {
    await regulatory.decidePolicy(me(req), idParam(req, 'Proposal'), validate(decisionBodySchema, req.body));
    return reply.code(204).send();
  });

  app.get('/ops/regulatory/kill-switches', signedIn, async (req) => ({
    items: await regulatory.listKillSwitches(me(req))
  }));

  app.post('/ops/regulatory/kill-switches', signedIn, async (req, reply) =>
    reply.code(201).send(await regulatory.engageKillSwitch(me(req), validate(engageKillSwitchBodySchema, req.body)))
  );

  app.post('/ops/regulatory/kill-switches/:id/release-request', signedIn, async (req, reply) => {
    await regulatory.requestRelease(me(req), idParam(req, 'Kill switch'));
    return reply.code(204).send();
  });

  app.post('/ops/regulatory/kill-switches/:id/release-approve', signedIn, async (req, reply) => {
    await regulatory.approveRelease(me(req), idParam(req, 'Kill switch'));
    return reply.code(204).send();
  });
}
