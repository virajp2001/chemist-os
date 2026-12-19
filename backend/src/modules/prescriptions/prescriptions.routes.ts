import type { FastifyInstance } from 'fastify';
import { notImplemented } from '@/shared/errors';

// Placeholder: there is no Prescription model in the schema yet.
export async function prescriptionsRoutes(app: FastifyInstance) {
  app.get('/', async () => []);

  app.post('/', async () => {
    throw notImplemented('Prescription module is not enabled in current core schema');
  });
}
