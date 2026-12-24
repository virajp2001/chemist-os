import type { FastifyInstance } from 'fastify';
import { authorize, getActorId } from '@/shared/authz';
import { validate } from '@/shared/validation';
import { holdBillSchema, holdNumberParamSchema } from './held-bills.schema';
import * as heldBillsService from './held-bills.service';

export async function heldBillsRoutes(app: FastifyInstance) {
  app.addHook('preHandler', authorize('CASHIER'));

  app.get('/', async () => heldBillsService.listHeldBills());

  app.post('/', async (req, reply) => {
    const input = validate(holdBillSchema, req.body);
    const result = await heldBillsService.holdBill(input, getActorId(req) ?? 'system');
    return reply.code(201).send(result);
  });

  app.get('/:holdNumber', async (req) => {
    const { holdNumber } = validate(holdNumberParamSchema, req.params);
    return heldBillsService.getHeldBill(holdNumber);
  });

  app.delete('/:holdNumber', async (req) => {
    const { holdNumber } = validate(holdNumberParamSchema, req.params);
    return heldBillsService.deleteHeldBill(holdNumber);
  });
}
