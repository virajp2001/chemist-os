import type { FastifyInstance } from 'fastify';
import { authorize } from '@/shared/authz';
import { unauthorized } from '@/shared/errors';
import { validate } from '@/shared/validation';
import { endShiftSchema, startShiftSchema } from './shifts.schema';
import * as shiftsService from './shifts.service';

export async function shiftsRoutes(app: FastifyInstance) {
  app.addHook('preHandler', authorize('CASHIER'));

  const userIdOf = (sub?: string) => {
    if (!sub) throw unauthorized();
    return sub;
  };

  app.get('/current', async (req) => shiftsService.getCurrentShift(userIdOf(req.authUser?.sub)));

  app.post('/start', async (req, reply) => {
    const input = validate(startShiftSchema, req.body);
    const shift = await shiftsService.startShift(userIdOf(req.authUser?.sub), input);
    return reply.code(201).send(shift);
  });

  app.post('/end', async (req) => {
    const input = validate(endShiftSchema, req.body);
    return shiftsService.endShift(userIdOf(req.authUser?.sub), input);
  });
}
