import { errorCodeSchema, type ErrorCode, type SyncOp } from '@chemist/contracts';
import {
  OutboxError,
  createOutbox,
  type CursorStore,
  type HlcClock,
  type Outbox,
  type OutboxStore,
  type RejectedOp
} from '@chemist/sync-core';
import { asText, type LocalDb, type SqlRow } from './db.js';
import { META_KEYS, getMeta, setMeta } from './meta.js';

/**
 * SQLite implementations of sync-core's `OutboxStore` and `CursorStore`, with the same contract as its memory
 * stores: FIFO by insertion (an AUTOINCREMENT sequence, never reused), duplicate `opId` refused, `markDone` removes
 * for good and ignores unknown ids, `markRejected` keeps the op with its reason and only the first call counts.
 */

function rowToOp(row: SqlRow): SyncOp {
  return {
    opId: asText(row.op_id) ?? '',
    type: asText(row.type) ?? '',
    hlc: asText(row.hlc) ?? '',
    payload: JSON.parse(asText(row.payload) ?? '{}') as Record<string, unknown>
  };
}

function toErrorCode(value: string | null): ErrorCode | undefined {
  if (value === null) return undefined;
  const parsed = errorCodeSchema.safeParse(value);
  return parsed.success ? parsed.data : undefined;
}

export class SqliteOutboxStore implements OutboxStore {
  constructor(private readonly db: LocalDb) {}

  async add(op: SyncOp): Promise<void> {
    const { changes } = await this.db.execute(
      `INSERT INTO outbox (op_id, type, hlc, payload) VALUES (?, ?, ?, ?) ON CONFLICT (op_id) DO NOTHING`,
      [op.opId, op.type, op.hlc, JSON.stringify(op.payload)]
    );
    if (changes === 0) throw new OutboxError('DUPLICATE_OP', 'an op with this opId is already stored');
  }

  async listPending(limit: number): Promise<SyncOp[]> {
    if (!(limit > 0)) return [];
    const rows = await this.db.query(
      'SELECT op_id, type, hlc, payload FROM outbox WHERE rejected = 0 ORDER BY seq LIMIT ?',
      [Math.trunc(limit)]
    );
    return rows.map(rowToOp);
  }

  async markDone(opIds: readonly string[]): Promise<void> {
    if (opIds.length === 0) return;
    await this.db.transaction(async (tx) => {
      for (const id of opIds) await tx.execute('DELETE FROM outbox WHERE op_id = ?', [id]);
    });
  }

  async markRejected(opId: string, code: ErrorCode | undefined, message: string | undefined): Promise<void> {
    await this.db.execute(
      'UPDATE outbox SET rejected = 1, reject_code = ?, reject_message = ? WHERE op_id = ? AND rejected = 0',
      [code ?? null, message ?? null, opId]
    );
  }

  async count(): Promise<number> {
    const rows = await this.db.query('SELECT count(*) AS n FROM outbox WHERE rejected = 0');
    return Number(rows[0]?.n ?? 0);
  }

  async listRejected(): Promise<RejectedOp[]> {
    const rows = await this.db.query(
      'SELECT op_id, type, hlc, payload, reject_code, reject_message FROM outbox WHERE rejected = 1 ORDER BY seq'
    );
    return rows.map((row) => ({
      op: rowToOp(row),
      code: toErrorCode(asText(row.reject_code)),
      message: asText(row.reject_message) ?? undefined
    }));
  }
}

export class SqliteCursorStore implements CursorStore {
  constructor(private readonly db: LocalDb) {}

  async get(shopId: string): Promise<string | undefined> {
    const rows = await this.db.query('SELECT cursor FROM sync_cursor WHERE shop_id = ?', [shopId]);
    return asText(rows[0]?.cursor) ?? undefined;
  }

  async set(shopId: string, cursor: string): Promise<void> {
    await this.db.execute(
      'INSERT INTO sync_cursor (shop_id, cursor) VALUES (?, ?) ON CONFLICT (shop_id) DO UPDATE SET cursor = excluded.cursor',
      [shopId, cursor]
    );
  }

  async clear(shopId: string): Promise<void> {
    await this.db.execute('DELETE FROM sync_cursor WHERE shop_id = ?', [shopId]);
  }
}

/**
 * Enqueue one sync op inside an open transaction `tx`, so it commits or rolls back together with the local write
 * it belongs to. The op is validated and sized by sync-core's outbox; the clock's last value is saved too (pass it
 * back to `createHlc` as `last` on the next start, see `readLastHlc`).
 */
export async function enqueueInTransaction(
  tx: LocalDb,
  clock: HlcClock,
  type: string,
  payload: Record<string, unknown>
): Promise<SyncOp> {
  const op = await createOutbox({ store: new SqliteOutboxStore(tx), clock }).enqueue(type, payload);
  await setMeta(tx, META_KEYS.lastHlc, op.hlc);
  return op;
}

/**
 * An `Outbox` whose ops get their HLC and storage position inside one database transaction, so ops made through
 * it and through the shop-item helpers share one consistent order.
 */
export function createLocalOutbox(db: LocalDb, clock: HlcClock): Outbox {
  return {
    enqueue(type, payload) {
      return db.transaction((tx) => enqueueInTransaction(tx, clock, type, payload));
    }
  };
}

/** The last HLC this device handed out, for `createHlc(deviceId, now, { last })` on app start. */
export async function readLastHlc(db: LocalDb): Promise<string | undefined> {
  return getMeta(db, META_KEYS.lastHlc);
}
