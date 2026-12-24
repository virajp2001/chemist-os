import type { FastifyInstance } from 'fastify';
import { prisma } from '@/lib/prisma';

export async function healthRoutes(app: FastifyInstance) {
  // Liveness: process is up.
  app.get('/', async () => ({
    status: 'ok',
    uptime: process.uptime(),
    timestamp: new Date().toISOString()
  }));

  // Readiness: dependencies (database) are reachable.
  app.get('/ready', async (_req, reply) => {
    try {
      await prisma.$queryRaw`SELECT 1`;
      return { status: 'ready' };
    } catch {
      return reply.code(503).send({ status: 'unavailable', error: 'Database unreachable' });
    }
  });
}
