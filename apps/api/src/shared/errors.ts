import { ErrorCode } from '@chemist/contracts';

/**
 * Domain error thrown by services. The central error handler turns it into
 * `{ error, code, details?, requestId }`, so services never touch request/reply.
 */
export class AppError extends Error {
  constructor(
    public readonly statusCode: number,
    public readonly code: ErrorCode,
    message: string,
    public readonly details?: unknown
  ) {
    super(message);
    this.name = 'AppError';
  }
}

export const badRequest = (message: string, details?: unknown, code: ErrorCode = ErrorCode.VALIDATION_FAILED) =>
  new AppError(400, code, message, details);
export const unauthenticated = (message = 'Authentication required') =>
  new AppError(401, ErrorCode.UNAUTHENTICATED, message);
export const forbidden = (message = 'Forbidden') => new AppError(403, ErrorCode.FORBIDDEN, message);
export const notFound = (message = 'Not found') => new AppError(404, ErrorCode.NOT_FOUND, message);
export const conflict = (message: string, details?: unknown) => new AppError(409, ErrorCode.CONFLICT, message, details);
/** A pharmacy business rule refused the action (e.g. RX_REQUIRED, BATCH_EXPIRED). */
export const ruleViolation = (code: ErrorCode, message: string, details?: unknown) =>
  new AppError(422, code, message, details);
