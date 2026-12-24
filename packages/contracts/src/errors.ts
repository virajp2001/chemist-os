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
  // Identity
  /** Access token expired: call /auth/refresh. */
  TOKEN_EXPIRED: 'TOKEN_EXPIRED',
  /** Session logged out, rotated token reused, or all sessions revoked: log in again. */
  SESSION_REVOKED: 'SESSION_REVOKED',
  INVALID_PHONE: 'INVALID_PHONE',
  OTP_INVALID: 'OTP_INVALID',
  /** No live code for this phone (expired, used, or too many wrong tries): request a new one. */
  OTP_EXPIRED: 'OTP_EXPIRED',
  PIN_NOT_SET: 'PIN_NOT_SET',
  PIN_INVALID: 'PIN_INVALID',
  PIN_TOO_WEAK: 'PIN_TOO_WEAK',
  PIN_LOCKED: 'PIN_LOCKED',
  // Shop onboarding and verification
  /** This licence number is already registered to another shop on the platform. */
  LICENCE_ALREADY_REGISTERED: 'LICENCE_ALREADY_REGISTERED',
  /** Something required for verification is missing; details.missing lists what. */
  ONBOARDING_INCOMPLETE: 'ONBOARDING_INCOMPLETE',
  /** Shop details are locked while a verification request is open or after verification. */
  SHOP_LOCKED: 'SHOP_LOCKED',
  /** Maker-checker: the approver must be a different person from the reviewer and the shop. */
  FOUR_EYES_REQUIRED: 'FOUR_EYES_REQUIRED',
  /** Sync: the deviceId in the request is not the device this session is bound to. */
  DEVICE_MISMATCH: 'DEVICE_MISMATCH',
  /** Sync: this opId was already used for a different command. */
  OP_ID_REUSED: 'OP_ID_REUSED',
  /** Sync: the server does not know this command type (client is newer than server). */
  UNKNOWN_COMMAND: 'UNKNOWN_COMMAND',
  /** Sync: the pull cursor is malformed or not from this server. */
  INVALID_CURSOR: 'INVALID_CURSOR',
  /** A newer or overlapping rule already covers this period. */
  RULE_OVERLAP: 'RULE_OVERLAP',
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
