import { type FastifyBaseLogger } from 'fastify';
import {
  ErrorCode,
  HLC_PATTERN,
  SYNC_LIMITS,
  type SyncChange,
  type SyncCommandType,
  type SyncFlag,
  type SyncOp,
  type SyncOpResult,
  type SyncPullQuery,
  type SyncPullResponse,
  type SyncPushBody,
  type SyncPushResponse
} from '@chemist/contracts';
import { type Db, type Tx } from '../../db/client.js';
import { withShop } from '../../db/tenancy.js';
import { AppError } from '../../shared/errors.js';
import { type AuthContext, type ShopAccess } from '../identity/auth.guard.js';
import { can } from '../identity/permissions.js';
import { type CommandHandler } from './sync.commands.js';
import { commandHash, decodeCursor, encodeCursor, invalidCursor } from './sync.cursor.js';

export const SYNC_RULES = {
  /** An op stamped further than this in the future (device clock ahead) is applied but flagged. */
  maxClockAheadMs: 10 * 60 * 1000,
  maxMessageLength: 300,
  /** Deepest nesting and most values allowed in one op payload (checked before hashing or parsing). */
  maxPayloadDepth: 32,
  maxPayloadValues: 5_000
} as const;

/**
 * Returns why a payload can never be stored, or null. Iterative, so hostile nesting cannot overflow the stack;
 * runs before anything recursive (hashing, JSON.stringify, zod) touches the payload.
 */
export function inspectPayload(payload: unknown): string | null {
  const stack: [unknown, number][] = [[payload, 0]];
  let values = 0;
  while (stack.length > 0) {
    const [value, depth] = stack.pop()!;
    if (++values > SYNC_RULES.maxPayloadValues) return 'payload: too many values';
    if (typeof value === 'string') {
      if (value.includes('\u0000')) return 'payload: text must not contain NUL characters';
      continue;
    }
    if (value === null || typeof value !== 'object') continue;
    if (depth >= SYNC_RULES.maxPayloadDepth) return 'payload: nested too deeply';
    for (const [key, child] of Object.entries(value)) {
      if (key.includes('\u0000')) return 'payload: field names must not contain NUL characters';
      stack.push([child, depth + 1]);
    }
  }
  return Buffer.byteLength(JSON.stringify(payload), 'utf8') > SYNC_LIMITS.maxPayloadBytes ? 'payload: too large' : null;
}

/** Prisma errors that mean "this data can never be stored", as opposed to a temporary failure. */
const PERMANENT_PRISMA_CODES = new Set([
  'P2000',
  'P2002',
  'P2003',
  'P2004',
  'P2005',
  'P2006',
  'P2007',
  'P2011',
  'P2012',
  'P2019',
  'P2020',
  'P2023'
]);

/**
 * True when a database error is about the data itself (SQLSTATE class 22 data exception or 23 integrity
 * violation, or the Prisma equivalents): retrying cannot help, so the op is rejected instead of blocking the queue.
 * Everything else (connection loss, timeouts, deadlocks, bugs) stays retryable.
 */
export function isPermanentDataError(err: unknown): boolean {
  const seen = new Set<unknown>();
  const queue: [unknown, number][] = [[err, 0]];
  while (queue.length > 0) {
    const [node, depth] = queue.shift()!;
    if (node === null || typeof node !== 'object' || seen.has(node) || depth > 5) continue;
    seen.add(node);
    for (const [key, value] of Object.entries(node)) {
      if (typeof value === 'string' && /^(code|originalCode|sqlState)$/.test(key)) {
        if (/^2[23][0-9A-Z]{3}$/.test(value) || PERMANENT_PRISMA_CODES.has(value)) return true;
      } else if (typeof value === 'object') {
        queue.push([value, depth + 1]);
      }
    }
    if ('cause' in node) queue.push([(node as { cause: unknown }).cause, depth + 1]);
  }
  return false;
}

export interface SyncServiceDeps {
  db: Db;
  commands: Record<SyncCommandType, CommandHandler>;
  log: FastifyBaseLogger;
  now?: () => number;
}

interface StoredOp {
  deviceId: string;
  payloadHash: Uint8Array;
  outcome: 'APPLIED' | 'REJECTED';
  code: string | null;
  message: string | null;
  flags: string[];
  result: unknown;
}

interface FeedRow {
  id: string;
  txid: string;
  entity: SyncChange['entity'];
  entity_id: string;
  op: SyncChange['op'];
  data: Record<string, unknown> | null;
}

const deviceMismatch = (message: string) => new AppError(403, ErrorCode.DEVICE_MISMATCH, message);
const clip = (text: string) =>
  text.length > SYNC_RULES.maxMessageLength ? `${text.slice(0, SYNC_RULES.maxMessageLength - 1)}…` : text;
const sameBytes = (a: Uint8Array, b: Uint8Array) => Buffer.from(a).equals(Buffer.from(b));
const asRecord = (v: unknown): Record<string, unknown> | undefined =>
  v !== null && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : undefined;

export function createSyncService(deps: SyncServiceDeps) {
  const { db, commands, log } = deps;
  const now = deps.now ?? Date.now;

  /** The session must be bound to this device (set at login), and the device must not be revoked for the shop. */
  async function touchDevice(
    auth: AuthContext,
    access: ShopAccess,
    deviceId: string,
    kind: 'push' | 'pull',
    appVersion?: string
  ) {
    const session = await db.session.findUnique({ where: { id: auth.sessionId }, select: { deviceId: true } });
    if (!session?.deviceId || session.deviceId !== deviceId) {
      throw deviceMismatch('This login is not bound to that device; sign in again on the device');
    }
    const [device] = await withShop(db, access.shopId, (tx) =>
      kind === 'push'
        ? tx.$queryRaw<{ revoked_at: Date | null }[]>`
            INSERT INTO sync.device (shop_id, id, last_membership_id, app_version, last_push_at)
            VALUES (${access.shopId}::uuid, ${deviceId}::uuid, ${access.membershipId}::uuid, ${appVersion ?? null}, now())
            ON CONFLICT (shop_id, id) DO UPDATE SET
              last_membership_id = EXCLUDED.last_membership_id,
              app_version = COALESCE(EXCLUDED.app_version, sync.device.app_version),
              last_push_at = EXCLUDED.last_push_at
            RETURNING revoked_at`
        : tx.$queryRaw<{ revoked_at: Date | null }[]>`
            INSERT INTO sync.device (shop_id, id, last_membership_id, last_pull_at)
            VALUES (${access.shopId}::uuid, ${deviceId}::uuid, ${access.membershipId}::uuid, now())
            ON CONFLICT (shop_id, id) DO UPDATE SET
              last_membership_id = EXCLUDED.last_membership_id,
              last_pull_at = EXCLUDED.last_pull_at
            RETURNING revoked_at`
    );
    if (device?.revoked_at) throw deviceMismatch('This device was removed from the shop');
  }

  function clockFlags(hlc: string): SyncFlag[] {
    const physical = Number(HLC_PATTERN.exec(hlc)?.[1] ?? 0);
    return physical > now() + SYNC_RULES.maxClockAheadMs ? ['CLOCK_SKEW'] : [];
  }

  /** Serialises work on one opId across concurrent requests, then reads any earlier outcome. */
  async function lockAndFind(tx: Tx, shopId: string, opId: string): Promise<StoredOp | null> {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${shopId}::text || ':' || ${opId}::text, 0))`;
    return tx.syncOp.findUnique({
      where: { shopId_opId: { shopId, opId } },
      select: { deviceId: true, payloadHash: true, outcome: true, code: true, message: true, flags: true, result: true }
    });
  }

  /**
   * The answer for an op seen before. Only the device that first sent it gets the stored outcome, and only a
   * member allowed to run the command sees its result (a stored result may carry shop data in later releases).
   */
  function replay(op: SyncOp, prior: StoredOp, hash: Uint8Array, access: ShopAccess, deviceId: string): SyncOpResult {
    if (prior.deviceId !== deviceId || !sameBytes(prior.payloadHash, hash)) {
      return {
        opId: op.opId,
        status: 'REJECTED',
        code: ErrorCode.OP_ID_REUSED,
        message: 'This opId was already used for a different command'
      };
    }
    const handler = Object.hasOwn(commands, op.type) ? commands[op.type as SyncCommandType] : undefined;
    if (handler && !can(access.role, handler.permission, access.isPharmacist)) {
      return { opId: op.opId, status: 'REJECTED', code: ErrorCode.FORBIDDEN, message: 'Your role cannot do this' };
    }
    const result = asRecord(prior.result);
    return {
      opId: op.opId,
      status: 'DUPLICATE',
      originalStatus: prior.outcome,
      ...(prior.code ? { code: prior.code as ErrorCode } : {}),
      ...(prior.message ? { message: prior.message } : {}),
      ...(prior.flags.length ? { flags: prior.flags as SyncFlag[] } : {}),
      ...(result ? { result } : {})
    };
  }

  async function record(
    tx: Tx,
    base: { shopId: string; opId: string; deviceId: string; membershipId: string; type: string; hlc: string },
    hash: Uint8Array<ArrayBuffer>,
    flags: SyncFlag[],
    outcome: { applied: Record<string, unknown> } | { code: ErrorCode; message: string }
  ) {
    await tx.syncOp.create({
      data: {
        ...base,
        type: clip(base.type),
        payloadHash: hash,
        flags,
        ...('applied' in outcome
          ? { outcome: 'APPLIED', result: outcome.applied as object }
          : { outcome: 'REJECTED', code: outcome.code, message: clip(outcome.message) })
      }
    });
  }

  /** Checks that need no database work. Returns a rejection or the validated payload. */
  function precheck(
    op: SyncOp,
    access: ShopAccess
  ): { reject: { code: ErrorCode; message: string } } | { handler: CommandHandler; payload: unknown } {
    if (!Object.hasOwn(commands, op.type)) {
      return { reject: { code: ErrorCode.UNKNOWN_COMMAND, message: `Unknown command type; update the app` } };
    }
    const handler = commands[op.type as SyncCommandType];
    if (!can(access.role, handler.permission, access.isPharmacist)) {
      return { reject: { code: ErrorCode.FORBIDDEN, message: 'Your role cannot do this' } };
    }
    const parsed = handler.schema.safeParse(op.payload);
    if (!parsed.success) {
      const first = parsed.error.issues[0];
      const where = first?.path.join('.') || 'payload';
      return { reject: { code: ErrorCode.VALIDATION_FAILED, message: `${where}: ${first?.message ?? 'invalid'}` } };
    }
    return { handler, payload: parsed.data };
  }

  async function processOp(auth: AuthContext, access: ShopAccess, deviceId: string, op: SyncOp): Promise<SyncOpResult> {
    const { shopId } = access;
    // Payloads that can never be stored are refused before hashing. The answer depends only on the payload,
    // so a re-push gets the same answer without a record.
    const problem = inspectPayload(op.payload);
    if (problem) return { opId: op.opId, status: 'REJECTED', code: ErrorCode.VALIDATION_FAILED, message: problem };
    const hash = commandHash(op.type, op.payload);
    const flags = clockFlags(op.hlc);
    const base = { shopId, opId: op.opId, deviceId, membershipId: access.membershipId, type: op.type, hlc: op.hlc };
    const withFlags = (r: SyncOpResult): SyncOpResult => (flags.length && !r.flags ? { ...r, flags } : r);

    const recordRejection = (code: ErrorCode, message: string) =>
      withShop(db, shopId, async (tx) => {
        const prior = await lockAndFind(tx, shopId, op.opId);
        if (prior) return replay(op, prior, hash, access, deviceId);
        await record(tx, base, hash, flags, { code, message });
        return withFlags({ opId: op.opId, status: 'REJECTED', code, message: clip(message) });
      });

    try {
      return await withShop(db, shopId, async (tx) => {
        const prior = await lockAndFind(tx, shopId, op.opId);
        if (prior) return replay(op, prior, hash, access, deviceId);
        const checked = precheck(op, access);
        if ('reject' in checked) {
          await record(tx, base, hash, flags, checked.reject);
          return withFlags({ opId: op.opId, status: 'REJECTED', ...checked.reject });
        }
        const result = await checked.handler.apply(
          tx,
          { access, personId: auth.personId, deviceId, opId: op.opId },
          checked.payload
        );
        await record(tx, base, hash, flags, { applied: result });
        return withFlags({ opId: op.opId, status: 'APPLIED', result });
      });
    } catch (applyErr) {
      let err: unknown = applyErr;
      try {
        // A business rule refused the command: its effects rolled back; keep the outcome so a re-push gets the same answer.
        if (applyErr instanceof AppError && applyErr.statusCode < 500) {
          return await recordRejection(applyErr.code, applyErr.message);
        }
        // The database refused the data itself (bad value, constraint): retrying would block the queue forever.
        if (isPermanentDataError(applyErr)) {
          log.warn({ opId: op.opId, type: op.type }, 'sync op rejected by the database');
          return await recordRejection(ErrorCode.VALIDATION_FAILED, 'The data could not be saved');
        }
      } catch (recordErr) {
        err = recordErr;
      }
      // Anything else (database down, timeout, bug) may succeed later: nothing was recorded, so the device retries.
      log.error({ err, opId: op.opId, type: op.type }, 'sync op failed; device will retry');
      return {
        opId: op.opId,
        status: 'RETRY',
        code: ErrorCode.INTERNAL_ERROR,
        message: 'Temporary problem; will retry'
      };
    }
  }

  return {
    async push(auth: AuthContext, access: ShopAccess, body: SyncPushBody): Promise<SyncPushResponse> {
      await touchDevice(auth, access, body.deviceId, 'push', body.appVersion);
      const results: SyncOpResult[] = [];
      let blocked = false;
      // In order, one transaction per op. After a RETRY the rest wait, so the device's order is preserved.
      for (const op of body.ops) {
        if (blocked) {
          results.push({ opId: op.opId, status: 'RETRY', message: 'Waiting for an earlier command' });
          continue;
        }
        const r = await processOp(auth, access, body.deviceId, op);
        if (r.status === 'RETRY') blocked = true;
        results.push(r);
      }
      return { results, serverTime: new Date(now()).toISOString() };
    },

    async pull(auth: AuthContext, access: ShopAccess, query: SyncPullQuery): Promise<SyncPullResponse> {
      const cursor = decodeCursor(query.cursor);
      await touchDevice(auth, access, query.deviceId, 'pull');
      // Safe high-water mark: every transaction below the snapshot's xmin has finished, so no row can
      // later appear behind the cursor. Rows of still-running transactions wait for the next pull.
      const rows = await withShop(db, access.shopId, async (tx) => {
        // A cursor from beyond this database's transaction counter means the database was restored or moved
        // (e.g. a logical restore). Its position means nothing here: make the device start over.
        const [{ xmax }] = await tx.$queryRaw<[{ xmax: string }]>`
          SELECT pg_snapshot_xmax(pg_current_snapshot())::text AS xmax`;
        if (cursor.txid >= BigInt(xmax)) throw invalidCursor();
        return tx.$queryRaw<FeedRow[]>`
          WITH safe AS (SELECT pg_snapshot_xmin(pg_current_snapshot()) AS hwm)
          SELECT c.id::text AS id, c.txid::text AS txid, c.entity, c.entity_id::text AS entity_id, c.op, c.data
          FROM sync.change_log c, safe
          WHERE c.shop_id = ${access.shopId}::uuid
            AND c.txid < safe.hwm
            AND (c.txid, c.id) > (${cursor.txid.toString()}::xid8, ${cursor.id.toString()}::bigint)
          ORDER BY c.txid, c.id
          LIMIT ${query.limit + 1}`;
      });
      const hasMore = rows.length > query.limit;
      const page = hasMore ? rows.slice(0, query.limit) : rows;
      const last = page.at(-1);
      return {
        changes: page.map((r) => ({ entity: r.entity, id: r.entity_id, version: r.id, op: r.op, data: r.data })),
        cursor: encodeCursor(last ? { txid: BigInt(last.txid), id: BigInt(last.id) } : cursor),
        hasMore,
        serverTime: new Date(now()).toISOString()
      };
    }
  };
}

export type SyncService = ReturnType<typeof createSyncService>;
