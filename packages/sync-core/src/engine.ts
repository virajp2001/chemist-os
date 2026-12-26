import {
  ErrorCode,
  SYNC_LIMITS,
  type SyncChange,
  type SyncOp,
  type SyncOpResult,
  syncCursorSchema,
  type SyncPullResponse
} from '@chemist/contracts';
import { isUuid } from '@chemist/domain';
import type { CursorStore } from './cursor-store.js';
import { utf8ByteLength, type OutboxStore } from './outbox.js';
import { SyncHttpError, SyncProtocolError, type SyncTransport } from './transport.js';

/**
 * Sync engine: one round = push the outbox, then pull the change feed (push first, so this device reads its own
 * writes back in the same round).
 *
 * Safety rules:
 * - Ops are pushed oldest first. An op is only marked done when the server acknowledged exactly that op in the
 *   response to the request that carried it. A lost response means the op is pushed again; the server answers
 *   DUPLICATE (push is idempotent by opId) and only then is it marked done.
 * - A RETRY result leaves the op pending and stops pushing later batches this round, so later commands never
 *   overtake an earlier one across batches.
 * - On pull, `applyChanges` runs BEFORE the new cursor is saved. A crash between the two re-pulls the page next
 *   time; it can never skip one.
 *
 * `applyChanges` contract (the app implements it against its local database):
 * - It must be idempotent: the same page may be delivered more than once (crash before the cursor was saved).
 * - Each change carries `version` (decimal string, compare as BigInt). Two writes to one row can arrive out of
 *   order, across pages or inside one page. Apply a change only if `shouldApply(storedVersion, change.version)`,
 *   where `storedVersion` is the version saved for that (entity, id). For DELETE, remove the row but keep a
 *   tombstone with the version, so an older UPSERT arriving later is ignored. `latestPerEntity(changes)` collapses
 *   a page to the newest change per row first.
 * - It should apply the whole page in one local transaction; if it throws, the cursor is not advanced.
 * - It must skip (and may report) changes for entities it does not know: a newer server adds entities while older
 *   app versions are in the field. Throwing on them would stop this device from ever syncing again.
 *
 * If the server answers INVALID_CURSOR, the stored cursor is cleared and the round ends with a retryable error; the
 * next round pulls the feed from the start, which the version rule above makes safe.
 */

export type SyncPhase = 'push' | 'pull';

export type SyncFailureKind =
  /** No response: offline, DNS, timeout, connection reset. */
  | 'NETWORK'
  /** The server answered with a non-2xx status. */
  | 'HTTP'
  /** The server's response broke the contract (bad JSON, wrong shape, results not matching the batch). */
  | 'PROTOCOL'
  /** The client built a request that breaks the contract: a client bug. */
  | 'CLIENT'
  /** `applyChanges` threw. */
  | 'APPLY'
  /** The outbox or cursor store threw, or the outbox kept returning ops already pushed this round. */
  | 'STORAGE';

export interface SyncFailure {
  kind: SyncFailureKind;
  phase: SyncPhase;
  retryable: boolean;
  status?: number;
  code?: ErrorCode;
  /** Developer-facing; never contains tokens, payloads or row data. */
  message: string;
}

export interface SyncReport {
  /** Ops the server applied in this round (APPLIED, or DUPLICATE of an earlier APPLIED). */
  pushed: number;
  /** Ops the server refused for good (REJECTED, or DUPLICATE of an earlier REJECTED); kept in the outbox. */
  rejected: number;
  /** Ops the server asked to send again later. */
  retried: number;
  /** Changes handed to `applyChanges`. */
  pulled: number;
  /** Pull pages fetched. */
  pages: number;
  /** True when the pull stopped at `maxPullPages` with more ready: call `syncOnce` again soon. */
  hasMore: boolean;
  /** Ops still pending after the round. Undefined if the outbox could not be read. */
  pendingOps: number | undefined;
  /** Set when the round stopped early. */
  error?: SyncFailure;
  /** Set when the app should run `syncOnce` again after this long (retryable error, or ops asked to RETRY). */
  retryInMs?: number;
  /** Set when the session is not usable (401/403, revoked, device mismatch): stop syncing until the user logs in. */
  authError?: { status: number; code: ErrorCode | undefined };
}

export interface SyncEngineOptions {
  shopId: string;
  deviceId: string;
  appVersion?: string;
  outbox: OutboxStore;
  cursors: CursorStore;
  transport: SyncTransport;
  /** Apply one pull page to local storage. See the contract above. */
  applyChanges: (changes: SyncChange[]) => Promise<void>;
  /** Returns [0, 1). Injected for tests. Default `Math.random`. */
  random?: () => number;
  /** Backoff cap. Default 5 minutes. */
  maxBackoffMs?: number;
  /** Backoff base. Default 1 second. */
  baseBackoffMs?: number;
  /** Pull page size. Default `SYNC_LIMITS.defaultPullLimit`. */
  pullLimit?: number;
  /** Most pull pages in one round, so one round cannot run forever. Default 50. */
  maxPullPages?: number;
  /**
   * Largest push request body in bytes. The API's body limit is 1 MiB, while 100 ops of 16 KiB would be 1.6 MiB, so
   * batches are also split by size. Default 1,000,000.
   */
  maxPushBytes?: number;
}

export interface SyncEngine {
  /** Run one push-then-pull round. Never rejects: failures are in the report. Concurrent calls share one round. */
  syncOnce(): Promise<SyncReport>;
}

export const DEFAULT_MAX_BACKOFF_MS = 5 * 60 * 1000;
export const DEFAULT_BASE_BACKOFF_MS = 1000;
/** Room for `{"deviceId":...,"appVersion":...,"ops":[...]}` around the ops. */
const PUSH_ENVELOPE_BYTES = 256;

const AUTH_CODES: ReadonlySet<ErrorCode> = new Set<ErrorCode>([
  ErrorCode.UNAUTHENTICATED,
  ErrorCode.TOKEN_EXPIRED,
  ErrorCode.SESSION_REVOKED,
  ErrorCode.FORBIDDEN,
  ErrorCode.DEVICE_MISMATCH
]);

/**
 * Full-jitter exponential backoff: a random delay in [0, min(cap, base * 2^attempt)).
 * `attempt` counts consecutive failed rounds, starting at 0.
 */
export function backoffDelay(attempt: number, random: () => number, baseMs: number, capMs: number): number {
  const exp = Math.min(Math.max(attempt, 0), 30);
  const ceiling = Math.min(capMs, baseMs * 2 ** exp);
  const r = Math.min(Math.max(random(), 0), 1);
  return Math.floor(r * ceiling);
}

/** Internal: stop the round with this failure. */
class StopRound extends Error {
  constructor(
    readonly failure: SyncFailure,
    readonly retryAfterMs?: number,
    readonly auth?: { status: number; code: ErrorCode | undefined }
  ) {
    super(failure.message);
  }
}

function classify(error: unknown, phase: SyncPhase): StopRound {
  if (error instanceof StopRound) return error;
  if (error instanceof SyncHttpError) {
    const { status, code } = error;
    const base = { kind: 'HTTP' as const, phase, status, message: error.message, ...(code ? { code } : {}) };
    if (status === 401 || status === 403 || (code !== undefined && AUTH_CODES.has(code))) {
      return new StopRound({ ...base, retryable: false }, undefined, { status, code });
    }
    const retryable = status === 408 || status === 429 || status >= 500;
    return new StopRound({ ...base, retryable }, retryable ? error.retryAfterMs : undefined);
  }
  if (error instanceof SyncProtocolError) {
    return error.direction === 'response'
      ? new StopRound({ kind: 'PROTOCOL', phase, retryable: true, message: error.message })
      : new StopRound({ kind: 'CLIENT', phase, retryable: false, message: error.message });
  }
  // fetch rejects with TypeError / AbortError when there is no usable response.
  return new StopRound({ kind: 'NETWORK', phase, retryable: true, message: 'network request failed' });
}

/** Take the longest prefix of `ops` that fits in `maxBytes` (always at least one op). */
function fitBatch(ops: SyncOp[], maxBytes: number): SyncOp[] {
  let size = PUSH_ENVELOPE_BYTES;
  let count = 0;
  for (const op of ops) {
    size += utf8ByteLength(JSON.stringify(op)) + 1;
    if (count > 0 && size > maxBytes) break;
    count += 1;
  }
  return ops.slice(0, count);
}

/** Check that `results` has exactly one entry per sent op and nothing else; return them keyed by opId. */
function matchResults(batch: SyncOp[], results: readonly SyncOpResult[] | undefined): Map<string, SyncOpResult> | null {
  if (!Array.isArray(results) || results.length !== batch.length) return null;
  const sent = new Set(batch.map((op) => op.opId));
  const byId = new Map<string, SyncOpResult>();
  for (const result of results) {
    if (!sent.has(result.opId) || byId.has(result.opId)) return null;
    byId.set(result.opId, result);
  }
  return byId.size === sent.size ? byId : null;
}

export function createSyncEngine(options: SyncEngineOptions): SyncEngine {
  if (!isUuid(options.deviceId)) throw new TypeError('deviceId must be a UUID');
  if (options.shopId.length === 0) throw new TypeError('shopId is required');
  const random = options.random ?? Math.random;
  const maxBackoffMs = options.maxBackoffMs ?? DEFAULT_MAX_BACKOFF_MS;
  const baseBackoffMs = options.baseBackoffMs ?? DEFAULT_BASE_BACKOFF_MS;
  const pullLimit = Math.min(Math.max(options.pullLimit ?? SYNC_LIMITS.defaultPullLimit, 1), SYNC_LIMITS.maxPullLimit);
  const maxPullPages = Math.max(options.maxPullPages ?? 50, 1);
  const maxPushBytes = options.maxPushBytes ?? 1_000_000;
  const { shopId, deviceId, outbox, cursors, transport } = options;

  /** Consecutive rounds that ended with a retryable problem; drives the backoff. */
  let failures = 0;
  let inFlight: Promise<SyncReport> | null = null;

  async function storage<T>(phase: SyncPhase, fn: () => Promise<T>): Promise<T> {
    try {
      return await fn();
    } catch (error) {
      if (error instanceof StopRound) throw error;
      throw new StopRound({ kind: 'STORAGE', phase, retryable: true, message: 'local storage failed' });
    }
  }

  async function push(report: SyncReport): Promise<void> {
    const sentThisRound = new Set<string>();
    for (;;) {
      const pending = await storage('push', () => outbox.listPending(SYNC_LIMITS.maxOpsPerPush));
      if (pending.length === 0) return;
      if (pending.some((op) => sentThisRound.has(op.opId))) {
        // A store that does not drop done/rejected ops would make us loop forever.
        throw new StopRound({
          kind: 'STORAGE',
          phase: 'push',
          retryable: true,
          message: 'outbox returned an op already pushed this round'
        });
      }
      const batch = fitBatch(pending, maxPushBytes);
      for (const op of batch) sentThisRound.add(op.opId);

      let results: readonly SyncOpResult[] | undefined;
      try {
        const response = await transport.push(shopId, {
          deviceId,
          ...(options.appVersion !== undefined ? { appVersion: options.appVersion } : {}),
          ops: batch
        });
        results = response.results;
      } catch (error) {
        throw classify(error, 'push');
      }

      const byId = matchResults(batch, results);
      if (!byId) {
        throw new StopRound({
          kind: 'PROTOCOL',
          phase: 'push',
          retryable: true,
          message: 'push results do not match the ops sent'
        });
      }

      const done: string[] = [];
      let retry = false;
      for (const op of batch) {
        const result = byId.get(op.opId);
        if (!result) continue; // unreachable: matchResults checked every op
        const rejectedBefore = result.status === 'DUPLICATE' && result.originalStatus === 'REJECTED';
        if (result.status === 'REJECTED' || rejectedBefore) {
          await storage('push', () => outbox.markRejected(op.opId, result.code, result.message));
          report.rejected += 1;
        } else if (result.status === 'APPLIED' || result.status === 'DUPLICATE') {
          done.push(op.opId);
        } else {
          retry = true;
          report.retried += 1;
        }
      }
      if (done.length > 0) {
        await storage('push', () => outbox.markDone(done));
        report.pushed += done.length;
      }
      if (retry) return;
    }
  }

  async function pull(report: SyncReport): Promise<void> {
    for (let page = 0; page < maxPullPages; page += 1) {
      const stored = await storage('pull', () => cursors.get(shopId));
      // A stored cursor the contract would refuse (corrupt storage, older format) is dropped: pull from the start.
      const cursor = stored !== undefined && syncCursorSchema.safeParse(stored).success ? stored : undefined;
      if (stored !== undefined && cursor === undefined) await storage('pull', () => cursors.clear(shopId));
      let response: SyncPullResponse;
      try {
        response = await transport.pull(shopId, {
          deviceId,
          limit: pullLimit,
          ...(cursor !== undefined ? { cursor } : {})
        });
      } catch (error) {
        if (error instanceof SyncHttpError && error.code === ErrorCode.INVALID_CURSOR) {
          // The server no longer knows our position. Start over next round; row versions make re-applying harmless.
          await storage('pull', () => cursors.clear(shopId));
          throw new StopRound({
            kind: 'HTTP',
            phase: 'pull',
            retryable: true,
            status: error.status,
            code: ErrorCode.INVALID_CURSOR,
            message: 'pull cursor was refused; it has been reset'
          });
        }
        throw classify(error, 'pull');
      }
      report.pages += 1;

      // Checked before applying, so a cursor we could not send back never leaves applied-but-unsaved changes behind.
      if (!syncCursorSchema.safeParse(response.cursor).success) {
        throw new StopRound({
          kind: 'PROTOCOL',
          phase: 'pull',
          retryable: true,
          message: 'pull response cursor is not valid'
        });
      }

      if (response.changes.length > 0) {
        try {
          await options.applyChanges(response.changes);
        } catch {
          throw new StopRound({ kind: 'APPLY', phase: 'pull', retryable: true, message: 'applying changes failed' });
        }
        report.pulled += response.changes.length;
      }
      if (response.cursor !== cursor) {
        const next = response.cursor;
        await storage('pull', () => cursors.set(shopId, next));
      }

      if (!response.hasMore) {
        report.hasMore = false;
        return;
      }
      if (response.cursor === cursor) {
        // hasMore with no progress would loop forever.
        throw new StopRound({
          kind: 'PROTOCOL',
          phase: 'pull',
          retryable: true,
          message: 'pull reported more changes but made no progress'
        });
      }
      report.hasMore = true;
    }
  }

  async function round(): Promise<SyncReport> {
    const report: SyncReport = {
      pushed: 0,
      rejected: 0,
      retried: 0,
      pulled: 0,
      pages: 0,
      hasMore: false,
      pendingOps: undefined
    };
    try {
      await push(report);
      await pull(report);
    } catch (error) {
      const stop =
        error instanceof StopRound
          ? error
          : new StopRound({ kind: 'CLIENT', phase: 'push', retryable: true, message: 'unexpected sync failure' });
      report.error = stop.failure;
      if (stop.auth) report.authError = stop.auth;
      if (stop.failure.retryable) {
        const delay = backoffDelay(failures, random, baseBackoffMs, maxBackoffMs);
        report.retryInMs = Math.max(delay, stop.retryAfterMs ?? 0);
        failures += 1;
      }
    }
    if (!report.error) {
      if (report.retried > 0) {
        report.retryInMs = backoffDelay(failures, random, baseBackoffMs, maxBackoffMs);
        failures += 1;
      } else {
        failures = 0;
      }
    }
    try {
      report.pendingOps = await outbox.count();
    } catch {
      report.pendingOps = undefined;
    }
    return report;
  }

  return {
    syncOnce() {
      if (!inFlight) {
        inFlight = round().finally(() => {
          inFlight = null;
        });
      }
      return inFlight;
    }
  };
}
