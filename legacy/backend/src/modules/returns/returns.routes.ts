import type { FastifyInstance } from 'fastify';
import { authorize, getActorId } from '@/shared/authz';
import { validate } from '@/shared/validation';
import { createReturnSchema } from './returns.schema';
import * as returnsService from './returns.service';

export async function returnsRoutes(app: FastifyInstance) {
  app.addHook('preHandler', authorize('CASHIER'));

  // Return history is not modelled separately yet.
  app.get('/', async () => []);

  app.post('/', async (req, reply) => {
    const input = validate(createReturnSchema, req.body);
    const result = await returnsService.createReturn(input, getActorId(req) ?? 'system');
    return reply.code(201).send(result);
  });
}
