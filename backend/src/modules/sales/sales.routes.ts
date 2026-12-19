import type { FastifyInstance } from 'fastify';
import { authorize, getActorId } from '@/shared/authz';
import { idParamSchema, validate } from '@/shared/validation';
import { createSaleSchema } from './sales.schema';
import * as salesService from './sales.service';

export async function salesRoutes(app: FastifyInstance) {
  app.addHook('preHandler', authorize('CASHIER'));

  app.get('/', async () => salesService.listSales());

  app.get('/:id', async (req) => {
    const { id } = validate(idParamSchema, req.params);
    return salesService.getSale(id);
  });

  app.post('/', async (req, reply) => {
    const input = validate(createSaleSchema, req.body);
    const sale = await salesService.createSale(input, getActorId(req) ?? input.soldById);
    return reply.code(201).send(sale);
  });
}
