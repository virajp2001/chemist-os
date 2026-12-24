import type { FastifyError, FastifyInstance } from 'fastify';
import { Prisma } from '@prisma/client';
import { AppError } from '@/shared/errors';

/**
 * Single place that turns thrown errors into HTTP responses.
 * Response shape: { error: string, details?: unknown }
 * (`error` is always a string; the frontend displays it directly.)
 */
export function registerErrorHandler(app: FastifyInstance) {
  app.setErrorHandler((err: FastifyError | Error, req, reply) => {
    if (err instanceof AppError) {
      if (err.statusCode >= 500) req.log.error(err);
      return reply.code(err.statusCode).send({ error: err.message, details: err.details });
    }

    if (err instanceof Prisma.PrismaClientKnownRequestError) {
      if (err.code === 'P2025') return reply.code(404).send({ error: 'Record not found' });
      if (err.code === 'P2002') return reply.code(409).send({ error: 'Record already exists', details: err.meta });
      if (err.code === 'P2003')
        return reply.code(400).send({ error: 'Related record does not exist', details: err.meta });
    }

    // Fastify's own errors (malformed JSON, payload too large, ...)
    const statusCode = 'statusCode' in err && typeof err.statusCode === 'number' ? err.statusCode : 500;
    if (statusCode < 500) {
      return reply.code(statusCode).send({ error: err.message });
    }

    req.log.error(err);
    return reply.code(500).send({ error: 'Internal server error' });
  });

  app.setNotFoundHandler((req, reply) => {
    reply.code(404).send({ error: `Route ${req.method} ${req.url} not found` });
  });
}
