import type { FastifyInstance } from 'fastify';
import { authorize, getActorId } from '@/shared/authz';
import { idParamSchema, validate } from '@/shared/validation';
import { supplierSchema } from './suppliers.schema';
import * as suppliersService from './suppliers.service';

export async function suppliersRoutes(app: FastifyInstance) {
  app.addHook('preHandler', authorize('PHARMACIST'));

  app.get('/', async () => suppliersService.listSuppliers());

  app.post('/', async (req, reply) => {
    const input = validate(supplierSchema, req.body);
    const created = await suppliersService.createSupplier(input, getActorId(req));
    return reply.code(201).send(created);
  });

  app.put('/:id', async (req) => {
    const { id } = validate(idParamSchema, req.params);
    const input = validate(supplierSchema, req.body);
    return suppliersService.updateSupplier(id, input, getActorId(req));
  });
}
