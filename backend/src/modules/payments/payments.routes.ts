import type { FastifyInstance } from 'fastify';
import { authorize } from '@/shared/authz';
import { notImplemented } from '@/shared/errors';
import * as paymentsService from './payments.service';

export async function paymentsRoutes(app: FastifyInstance) {
  app.get('/', { preHandler: authorize('CASHIER') }, async () => paymentsService.listPayments());

  app.post('/', async () => {
    throw notImplemented('Use /sales endpoint for payment capture');
  });
}
