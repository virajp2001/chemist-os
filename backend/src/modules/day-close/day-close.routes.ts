import type { FastifyInstance } from 'fastify';
import { authorize, getActorId } from '@/shared/authz';
import * as dayCloseService from './day-close.service';

export async function dayCloseRoutes(app: FastifyInstance) {
  app.get('/status', { preHandler: authorize('CASHIER') }, async () => dayCloseService.getStatus());

  app.post('/', { preHandler: authorize('PHARMACIST') }, async (req, reply) => {
    const record = await dayCloseService.closeDay(getActorId(req) ?? 'system');
    return reply.code(201).send(record);
  });
}
