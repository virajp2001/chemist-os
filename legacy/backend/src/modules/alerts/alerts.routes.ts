import type { FastifyInstance } from 'fastify';
import { authorize } from '@/shared/authz';
import { idParamSchema, validate } from '@/shared/validation';
import * as alertsService from './alerts.service';

export async function alertsRoutes(app: FastifyInstance) {
  app.get('/', { preHandler: authorize('PHARMACIST') }, async () => alertsService.listAlerts());

  // Alerts are computed on the fly, so there is nothing to regenerate or persist yet.
  app.post('/refresh', { preHandler: authorize('PHARMACIST') }, async () => ({ generated: 0 }));

  app.patch('/:id/read', { preHandler: authorize('CASHIER') }, async (req) => {
    const { id } = validate(idParamSchema, req.params);
    return { id, isRead: true };
  });
}
