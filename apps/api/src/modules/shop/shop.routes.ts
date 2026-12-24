import { type FastifyInstance, type FastifyRequest } from 'fastify';
import {
  addLicenceBodySchema,
  addPharmacistBodySchema,
  createShopBodySchema,
  rejectBodySchema,
  reviewBodySchema,
  setLocationBodySchema,
  updatePharmacistBodySchema,
  updateShopBodySchema
} from '@chemist/contracts';
import { isUuid } from '@chemist/domain';
import { notFound } from '../../shared/errors.js';
import { validate } from '../../shared/validation.js';
import { authOf, shopAccessOf, type AuthGuards } from '../identity/auth.guard.js';
import { type OpsRole, type VerificationService } from '../ops/verification.service.js';
import { type ShopService } from './shop.service.js';

export interface ShopRoutesOptions {
  shops: ShopService;
  verification: VerificationService;
  guards: AuthGuards;
}

const idParam = (req: FastifyRequest, name: string, what: string): string => {
  const value = (req.params as Record<string, string | undefined>)[name] ?? '';
  if (!isUuid(value)) throw notFound(`${what} not found`);
  return value;
};

export async function shopRoutes(app: FastifyInstance, opts: ShopRoutesOptions): Promise<void> {
  const { shops, verification, guards } = opts;
  const signedIn = { preHandler: [guards.authenticate] };
  const view = { preHandler: [guards.authenticate, guards.requireShop('shop.view')] };
  const manage = { preHandler: [guards.authenticate, guards.requireShop('shop.manage')] };

  // ── Reference data (public; changes rarely, cached) ──
  app.get('/ref/states', async (_req, reply) => {
    reply.header('cache-control', 'public, max-age=3600');
    return shops.listStates();
  });
  app.get('/ref/states/:code/districts', async (req, reply) => {
    reply.header('cache-control', 'public, max-age=3600');
    return shops.listDistricts((req.params as { code: string }).code);
  });

  // ── Onboarding (owner) ──
  app.post('/shops', signedIn, async (req, reply) => {
    const body = validate(createShopBodySchema, req.body);
    return reply.code(201).send(await shops.create(authOf(req).personId, body));
  });

  app.get('/shops/:shopId', view, async (req) => shops.detail(shopAccessOf(req)));

  app.patch('/shops/:shopId', manage, async (req) =>
    shops.update(shopAccessOf(req), authOf(req).personId, validate(updateShopBodySchema, req.body))
  );

  app.put('/shops/:shopId/location', manage, async (req) =>
    shops.setLocation(shopAccessOf(req), authOf(req).personId, validate(setLocationBodySchema, req.body))
  );

  app.post('/shops/:shopId/licences', manage, async (req, reply) => {
    const body = validate(addLicenceBodySchema, req.body);
    return reply.code(201).send(await shops.addLicence(shopAccessOf(req), authOf(req).personId, body));
  });

  app.delete('/shops/:shopId/licences/:licenceId', manage, async (req) =>
    shops.removeLicence(shopAccessOf(req), authOf(req).personId, idParam(req, 'licenceId', 'Licence'))
  );

  app.post('/shops/:shopId/pharmacists', manage, async (req, reply) => {
    const body = validate(addPharmacistBodySchema, req.body);
    return reply.code(201).send(await shops.addPharmacist(shopAccessOf(req), authOf(req).personId, body));
  });

  app.patch('/shops/:shopId/pharmacists/:pharmacistId', manage, async (req) => {
    validate(updatePharmacistBodySchema, req.body);
    return shops.deactivatePharmacist(
      shopAccessOf(req),
      authOf(req).personId,
      idParam(req, 'pharmacistId', 'Pharmacist')
    );
  });

  app.post('/shops/:shopId/verification', manage, async (req) =>
    shops.submitForVerification(shopAccessOf(req), authOf(req).personId)
  );

  app.post('/shops/:shopId/verification/withdraw', manage, async (req) =>
    shops.withdrawVerification(shopAccessOf(req), authOf(req).personId)
  );

  // ── Ops verification queue (maker-checker) ──
  const ops =
    (...needed: OpsRole[]) =>
    async (req: FastifyRequest) => {
      verification.forbiddenUnless(await verification.rolesOf(authOf(req).personId), needed);
    };
  const anyOps = { preHandler: [guards.authenticate, ops('LICENCE_REVIEWER', 'LICENCE_APPROVER')] };

  app.get('/ops/verifications', anyOps, async (req) => verification.queue(authOf(req).personId));

  app.get('/ops/verifications/:id', anyOps, async (req) =>
    verification.detail(authOf(req).personId, idParam(req, 'id', 'Verification request'))
  );

  app.post(
    '/ops/verifications/:id/review',
    { preHandler: [guards.authenticate, ops('LICENCE_REVIEWER')] },
    async (req, reply) => {
      await verification.review(
        authOf(req).personId,
        idParam(req, 'id', 'Verification request'),
        validate(reviewBodySchema, req.body)
      );
      return reply.code(204).send();
    }
  );

  app.post(
    '/ops/verifications/:id/approve',
    { preHandler: [guards.authenticate, ops('LICENCE_APPROVER')] },
    async (req, reply) => {
      await verification.approve(authOf(req).personId, idParam(req, 'id', 'Verification request'));
      return reply.code(204).send();
    }
  );

  app.post('/ops/verifications/:id/reject', anyOps, async (req, reply) => {
    const { reason } = validate(rejectBodySchema, req.body);
    await verification.reject(authOf(req).personId, idParam(req, 'id', 'Verification request'), reason);
    return reply.code(204).send();
  });
}
