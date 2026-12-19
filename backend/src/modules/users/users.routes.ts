import type { FastifyInstance } from 'fastify';
import { authorize, getActorId } from '@/shared/authz';
import { idParamSchema, validate } from '@/shared/validation';
import { createUserSchema, updateUserSchema } from './users.schema';
import * as usersService from './users.service';

export async function usersRoutes(app: FastifyInstance) {
  app.addHook('preHandler', authorize('ADMIN'));

  app.get('/', async () => usersService.listUsers());

  app.post('/', async (req, reply) => {
    const input = validate(createUserSchema, req.body);
    const created = await usersService.createUser(input, getActorId(req));
    return reply.code(201).send(created);
  });

  app.patch('/:id', async (req) => {
    const { id } = validate(idParamSchema, req.params);
    const input = validate(updateUserSchema, req.body);
    return usersService.updateUser(id, input, getActorId(req));
  });
}
