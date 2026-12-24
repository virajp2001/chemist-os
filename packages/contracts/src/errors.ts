import { z } from 'zod';

/**
 * Stable, machine-readable error codes. Apps translate these into the user's
 * language; the `error` text in a response is a developer-facing English fallback.
 * Never rename a code once shipped: add a new one instead.
 */
export const ErrorCode = {
  // Generic
  VALIDATION_FAILED: 'VALIDATION_FAILED',
  MALFORMED_REQUEST: 'MALFORMED_REQUEST',
  UNAUTHENTICATED: 'UNAUTHENTICATED',
  FORBIDDEN: 'FORBIDDEN',
  NOT_FOUND: 'NOT_FOUND',
  ROUTE_NOT_FOUND: 'ROUTE_NOT_FOUND',
  CONFLICT: 'CONFLICT',
  RATE_LIMITED: 'RATE_LIMITED',
  PAYLOAD_TOO_LARGE: 'PAYLOAD_TOO_LARGE',
  SERVICE_UNAVAILABLE: 'SERVICE_UNAVAILABLE',
  INTERNAL_ERROR: 'INTERNAL_ERROR',
  // Pharmacy rules (used from R1)
  RX_REQUIRED: 'RX_REQUIRED',
  BATCH_EXPIRED: 'BATCH_EXPIRED',
  ABOVE_MRP: 'ABOVE_MRP',
  SCHEDULE_BLOCKED: 'SCHEDULE_BLOCKED',
  LICENCE_SCOPE: 'LICENCE_SCOPE',
  PHARMACIST_REQUIRED: 'PHARMACIST_REQUIRED',
  INSUFFICIENT_STOCK: 'INSUFFICIENT_STOCK'
} as const;

export type ErrorCode = (typeof ErrorCode)[keyof typeof ErrorCode];

export const errorCodeSchema = z.enum(Object.values(ErrorCode) as [ErrorCode, ...ErrorCode[]]);

/** Every error response from the API has this shape. */
export const errorResponseSchema = z.object({
  error: z.string(),
  code: errorCodeSchema,
  details: z.unknown().optional(),
  requestId: z.string().optional()
});

export type ErrorResponse = z.infer<typeof errorResponseSchema>;
