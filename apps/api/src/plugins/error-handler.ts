import { type FastifyError, type FastifyInstance, type FastifyRequest } from 'fastify';
import { ErrorCode, type ErrorResponse } from '@chemist/contracts';
import { AppError } from '../shared/errors.js';

/** Map Fastify/plugin errors below 500 to a stable code. */
function codeForClientError(err: FastifyError, statusCode: number): ErrorCode {
  if (err.validation) return ErrorCode.VALIDATION_FAILED;
  switch (statusCode) {
    case 401:
      return ErrorCode.UNAUTHENTICATED;
    case 403:
      return ErrorCode.FORBIDDEN;
    case 404:
      return ErrorCode.NOT_FOUND;
    case 409:
      return ErrorCode.CONFLICT;
    case 413:
      return ErrorCode.PAYLOAD_TOO_LARGE;
    case 429:
      return ErrorCode.RATE_LIMITED;
    default:
      return ErrorCode.MALFORMED_REQUEST;
  }
}

const body = (req: FastifyRequest, error: string, code: ErrorCode, details?: unknown): ErrorResponse => ({
  error,
  code,
  ...(details === undefined ? {} : { details }),
  requestId: req.id
});

/**
 * The single place that turns thrown errors into HTTP responses.
 * Shape: { error, code, details?, requestId }. Internal details of 5xx errors are logged, never sent.
 */
export function registerErrorHandler(app: FastifyInstance): void {
  app.setErrorHandler((err: FastifyError | AppError, req, reply) => {
    if (err instanceof AppError) {
      if (err.statusCode >= 500) req.log.error({ err }, 'application error');
      return reply.code(err.statusCode).send(body(req, err.message, err.code, err.details));
    }

    const statusCode = typeof err.statusCode === 'number' ? err.statusCode : 500;
    if (statusCode < 500) {
      return reply.code(statusCode).send(body(req, err.message, codeForClientError(err, statusCode)));
    }

    req.log.error({ err }, 'unhandled error');
    return reply.code(500).send(body(req, 'Internal server error', ErrorCode.INTERNAL_ERROR));
  });

  app.setNotFoundHandler((req, reply) => {
    reply
      .code(404)
      .send(body(req, `Route ${req.method} ${req.url.split('?')[0]} not found`, ErrorCode.ROUTE_NOT_FOUND));
  });
}
