import type { FastifyInstance } from 'fastify';
import { notImplemented } from '@/shared/errors';

// Placeholder: there is no Expense model in the schema yet.
export async function expensesRoutes(app: FastifyInstance) {
  app.get('/', async () => []);

  app.post('/', async () => {
    throw notImplemented('Expense model not available in current core schema');
  });
}
