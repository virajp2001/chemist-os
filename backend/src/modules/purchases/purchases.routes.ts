import type { FastifyInstance } from 'fastify';
import { authorize, getActorId } from '@/shared/authz';
import { idParamSchema, validate } from '@/shared/validation';
import { stockInSchema } from './purchases.schema';
import * as purchasesService from './purchases.service';

export async function purchasesRoutes(app: FastifyInstance) {
  app.get('/', { preHandler: authorize('CASHIER') }, async () => purchasesService.listPurchases());

  app.post('/', { preHandler: authorize('PHARMACIST') }, async (req, reply) => {
    const input = validate(stockInSchema, req.body);
    const created = await purchasesService.receiveStock(input, getActorId(req) ?? 'system');
    return reply.code(201).send(created);
  });

  // Purchase orders are not modelled yet: stock is received directly as batches.
  app.post('/:id/receive', { preHandler: authorize('PHARMACIST') }, async (req) => {
    const { id } = validate(idParamSchema, req.params);
    return purchasesService.getPurchase(id);
  });
}
