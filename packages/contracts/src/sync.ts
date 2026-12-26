import { z } from 'zod';
import { errorCodeSchema } from './errors.js';

/**
 * Offline sync (ADR-007): devices push commands, then pull a change feed.
 *
 * - Push is idempotent by `opId`: the same op pushed twice is applied once, and the second push gets the stored result.
 * - Pull returns changes strictly in commit-safe order. The cursor is opaque to clients; send back exactly what you got.
 * - 403 DEVICE_MISMATCH: the login is not bound to this device, or the device was removed. Sign in again; do not retry.
 * - An op whose HLC is more than 10 minutes ahead of server time is applied and flagged CLOCK_SKEW.
 */

export const SYNC_LIMITS = {
  /** Most ops in one push request. */
  maxOpsPerPush: 100,
  /** Largest JSON payload of one op, in bytes (UTF-8). */
  maxPayloadBytes: 16 * 1024,
  /** Default and largest page size for pull. */
  defaultPullLimit: 200,
  maxPullLimit: 500
} as const;

/**
 * Hybrid logical clock, encoded so that plain string comparison orders it:
 * `<physical ms, 13 digits>-<counter, 4 digits>-<node id>`, e.g. `1767225600000-0003-<deviceId>`.
 */
export const HLC_PATTERN = /^(\d{13})-(\d{4})-([0-9a-f-]{36})$/;
export const hlcSchema = z.string().regex(HLC_PATTERN, 'invalid HLC');

/** Command types the server knows. Grows with each release (R1 adds billing, stock, khata). */
export const syncCommandTypeSchema = z.enum([
  'shop.updateProfile',
  'inventory.addSku',
  'inventory.addLocalItem',
  'inventory.updateSku'
]);
export type SyncCommandType = z.infer<typeof syncCommandTypeSchema>;

export const syncOpSchema = z.object({
  /** Client-generated UUID (v7 recommended). The idempotency key. */
  opId: z.uuid(),
  /** Free string so an old server can reject a newer client's unknown type per op, not the whole batch. */
  type: z
    .string()
    .max(64)
    .regex(/^[a-z][a-zA-Z0-9]*(\.[a-z][a-zA-Z0-9]*)+$/, 'command type like "shop.updateProfile"'),
  hlc: hlcSchema,
  payload: z.record(z.string(), z.unknown())
});
export type SyncOp = z.infer<typeof syncOpSchema>;

export const syncPushBodySchema = z.object({
  /** Must match the device the session is bound to. */
  deviceId: z.uuid(),
  appVersion: z
    .string()
    .regex(/^[0-9A-Za-z.+-]{1,32}$/)
    .optional(),
  ops: z.array(syncOpSchema).min(1).max(SYNC_LIMITS.maxOpsPerPush)
});
export type SyncPushBody = z.infer<typeof syncPushBodySchema>;

/**
 * - APPLIED: done now.
 * - DUPLICATE: already done earlier; `result` is the stored outcome of the first push.
 * - REJECTED: will never apply (validation, permission, unknown type). The client drops it and shows the reason.
 * - RETRY: a temporary failure; push the same op again later.
 */
export const syncOpStatusSchema = z.enum(['APPLIED', 'DUPLICATE', 'REJECTED', 'RETRY']);
export type SyncOpStatus = z.infer<typeof syncOpStatusSchema>;

export const syncFlagSchema = z.enum(['CLOCK_SKEW']);
export type SyncFlag = z.infer<typeof syncFlagSchema>;

export const syncOpResultSchema = z.object({
  opId: z.uuid(),
  status: syncOpStatusSchema,
  /** For DUPLICATE: the status the op got the first time (APPLIED or REJECTED). */
  originalStatus: z.enum(['APPLIED', 'REJECTED']).optional(),
  code: errorCodeSchema.optional(),
  message: z.string().optional(),
  flags: z.array(syncFlagSchema).optional(),
  result: z.record(z.string(), z.unknown()).optional()
});
export type SyncOpResult = z.infer<typeof syncOpResultSchema>;

export const syncPushResponseSchema = z.object({
  results: z.array(syncOpResultSchema),
  serverTime: z.string()
});
export type SyncPushResponse = z.infer<typeof syncPushResponseSchema>;

/**
 * Opaque feed position. If the server answers 400 INVALID_CURSOR, drop the stored cursor and pull from the
 * start: changes carry versions, so re-applying old ones is harmless.
 */
export const syncCursorSchema = z
  .string()
  .min(1)
  .max(64)
  .regex(/^[A-Za-z0-9_-]+$/);

export const syncPullQuerySchema = z.object({
  deviceId: z.uuid(),
  /** Omit on first sync. */
  cursor: syncCursorSchema.optional(),
  limit: z.coerce.number().int().min(1).max(SYNC_LIMITS.maxPullLimit).default(SYNC_LIMITS.defaultPullLimit)
});
export type SyncPullQuery = z.infer<typeof syncPullQuerySchema>;

/**
 * Entities this version of the contract knows (and the server emits). Grows with each release, so it is NOT the
 * wire format: see `syncEntityNameSchema`.
 */
export const syncEntitySchema = z.enum(['shop', 'membership', 'pharmacist', 'drug_licence', 'shop_sku']);
export type SyncEntity = z.infer<typeof syncEntitySchema>;

/**
 * An entity name on the wire. Clients must accept names they do not know, because a newer server adds entities
 * (every R1 sprint does) while older app versions are still in the field: a device skips and reports such
 * changes instead of failing the whole pull. The server only ever emits `syncEntitySchema` names.
 */
export const SYNC_ENTITY_NAME_PATTERN = /^[a-z][a-z0-9_]{0,63}$/;
export const syncEntityNameSchema = z.string().regex(SYNC_ENTITY_NAME_PATTERN, 'entity name like "shop_sku"');

/** True if this contract version knows the entity. */
export const isKnownSyncEntity = (name: string): name is SyncEntity => syncEntitySchema.safeParse(name).success;

export const syncChangeSchema = z.object({
  /** Free string (forward compatible): see `syncEntityNameSchema`. Narrow with `isKnownSyncEntity`. */
  entity: syncEntityNameSchema,
  id: z.string(),
  /**
   * Monotonic per entity: a later write to the same row always has a larger version. Changes arrive in a
   * commit-safe order, but two writes to one row can arrive out of order, so the device applies a change only
   * if its version is greater than the version it stored for that row (decimal string; compare as BigInt).
   */
  version: z.string().regex(/^\d{1,19}$/),
  op: z.enum(['UPSERT', 'DELETE']),
  /** Row data for UPSERT (sensitive columns removed); null for DELETE. */
  data: z.record(z.string(), z.unknown()).nullable()
});
export type SyncChange = z.infer<typeof syncChangeSchema>;

export const syncPullResponseSchema = z.object({
  changes: z.array(syncChangeSchema),
  /** Send this back on the next pull. Unchanged if there was nothing new. */
  cursor: syncCursorSchema,
  /** More changes are ready now; pull again straight away. */
  hasMore: z.boolean(),
  serverTime: z.string()
});
export type SyncPullResponse = z.infer<typeof syncPullResponseSchema>;
