import { SYNC_LIMITS, syncOpSchema, type ErrorCode, type SyncOp } from '@chemist/contracts';
import { newId } from '@chemist/domain';
import type { HlcClock } from './hlc.js';

/**
 * Outbox: commands made on this device, waiting to be pushed.
 *
 * Contract for every `OutboxStore` implementation (memory here; SQLite on the device):
 * - `listPending` returns pending ops in the order they were added (FIFO), oldest first. The engine relies on this
 *   to push commands in the order the user made them.
 * - `markDone` removes ops for good; unknown ids are ignored (the op may already be gone).
 * - `markRejected` moves a pending op out of the pending queue and keeps it, with the reason, for the user to see.
 * - `add` refuses a duplicate `opId`.
 * - All methods are atomic on their own; writes for several ids in one call should be one transaction.
 */
export interface RejectedOp {
  op: SyncOp;
  code: ErrorCode | undefined;
  message: string | undefined;
}

export interface OutboxStore {
  add(op: SyncOp): Promise<void>;
  listPending(limit: number): Promise<SyncOp[]>;
  markDone(opIds: readonly string[]): Promise<void>;
  markRejected(opId: string, code: ErrorCode | undefined, message: string | undefined): Promise<void>;
  /** Number of pending ops (rejected ops are not counted). */
  count(): Promise<number>;
  listRejected(): Promise<RejectedOp[]>;
}

export type OutboxErrorCode = 'INVALID_TYPE' | 'INVALID_PAYLOAD' | 'PAYLOAD_TOO_LARGE' | 'DUPLICATE_OP';

export class OutboxError extends Error {
  override readonly name = 'OutboxError';
  constructor(
    readonly code: OutboxErrorCode,
    message: string
  ) {
    super(message);
  }
}

const encoder = new TextEncoder();

/** Size in bytes of a string once encoded as UTF-8. */
export function utf8ByteLength(text: string): number {
  return encoder.encode(text).byteLength;
}

/** Deep copy of JSON-safe data, so callers cannot change stored ops through a shared reference. */
function cloneOp(op: SyncOp): SyncOp {
  return JSON.parse(JSON.stringify(op)) as SyncOp;
}

interface StoredOp {
  op: SyncOp;
  rejected: { code: ErrorCode | undefined; message: string | undefined } | null;
}

/** In-memory store for tests and the web build. Not durable: ops are lost when the page closes. */
export class MemoryOutboxStore implements OutboxStore {
  /** Map keeps insertion order, which is the FIFO order. */
  readonly #ops = new Map<string, StoredOp>();

  async add(op: SyncOp): Promise<void> {
    if (this.#ops.has(op.opId)) throw new OutboxError('DUPLICATE_OP', 'an op with this opId is already stored');
    this.#ops.set(op.opId, { op: cloneOp(op), rejected: null });
  }

  async listPending(limit: number): Promise<SyncOp[]> {
    const result: SyncOp[] = [];
    if (limit <= 0) return result;
    for (const entry of this.#ops.values()) {
      if (entry.rejected) continue;
      result.push(cloneOp(entry.op));
      if (result.length >= limit) break;
    }
    return result;
  }

  async markDone(opIds: readonly string[]): Promise<void> {
    for (const id of opIds) this.#ops.delete(id);
  }

  async markRejected(opId: string, code: ErrorCode | undefined, message: string | undefined): Promise<void> {
    const entry = this.#ops.get(opId);
    if (!entry || entry.rejected) return;
    entry.rejected = { code, message };
  }

  async count(): Promise<number> {
    let pending = 0;
    for (const entry of this.#ops.values()) if (!entry.rejected) pending += 1;
    return pending;
  }

  async listRejected(): Promise<RejectedOp[]> {
    const result: RejectedOp[] = [];
    for (const entry of this.#ops.values()) {
      if (entry.rejected) result.push({ op: cloneOp(entry.op), ...entry.rejected });
    }
    return result;
  }
}

export interface OutboxOptions {
  store: OutboxStore;
  clock: HlcClock;
  /** Defaults to `SYNC_LIMITS.maxPayloadBytes`; can only be lowered. */
  maxPayloadBytes?: number;
}

export interface Outbox {
  /**
   * Validate and store a new command. The payload is stored as its JSON round-trip (so `undefined` fields disappear,
   * exactly as the server will see them) and later changes to the caller's object do not affect it.
   * Calls are serialised: ops get HLCs and storage positions in call order, even when callers do not await.
   */
  enqueue(type: string, payload: Record<string, unknown>): Promise<SyncOp>;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const proto: unknown = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

export function createOutbox(options: OutboxOptions): Outbox {
  const maxPayloadBytes = Math.min(options.maxPayloadBytes ?? SYNC_LIMITS.maxPayloadBytes, SYNC_LIMITS.maxPayloadBytes);
  let queue: Promise<unknown> = Promise.resolve();

  function build(type: string, payload: Record<string, unknown>): SyncOp {
    if (typeof type !== 'string' || !syncOpSchema.shape.type.safeParse(type).success) {
      throw new OutboxError('INVALID_TYPE', 'op type must look like "shop.updateProfile" (max 64 characters)');
    }
    if (!isPlainObject(payload)) {
      throw new OutboxError('INVALID_PAYLOAD', 'op payload must be a plain object');
    }
    let json: string;
    try {
      json = JSON.stringify(payload);
    } catch {
      throw new OutboxError('INVALID_PAYLOAD', 'op payload is not JSON-serialisable');
    }
    if (utf8ByteLength(json) > maxPayloadBytes) {
      throw new OutboxError('PAYLOAD_TOO_LARGE', `op payload is larger than ${maxPayloadBytes} bytes`);
    }
    const op: SyncOp = {
      opId: newId(),
      type,
      hlc: options.clock.tick(),
      payload: JSON.parse(json) as Record<string, unknown>
    };
    if (!syncOpSchema.safeParse(op).success) {
      throw new OutboxError('INVALID_PAYLOAD', 'op does not match the sync contract');
    }
    return op;
  }

  return {
    enqueue(type, payload) {
      const run = queue.then(async () => {
        const op = build(type, payload);
        await options.store.add(op);
        return op;
      });
      // Keep the chain alive after a failed enqueue; the caller still sees the rejection through `run`.
      queue = run.catch(() => undefined);
      return run;
    }
  };
}
