import { addSkuResultSchema, type SyncOp, type SyncOpResult } from '@chemist/contracts';
import type { SyncTransport } from '@chemist/sync-core';
import { asText, queryOne, type LocalDb } from './db.js';

/**
 * What the device does with push results that change local rows. The sync-core engine only marks ops done or
 * rejected; results that carry data (a merged SKU id) are handled here, through a transport wrapper, BEFORE the
 * engine marks the op done. If handling fails, the push counts as failed, the op stays pending and is pushed again;
 * the server answers DUPLICATE with the stored result, so handling it twice is safe.
 */

const ADD_TYPES: ReadonlySet<string> = new Set(['inventory.addSku', 'inventory.addLocalItem']);

export type PushResultHandler = (ops: readonly SyncOp[], results: readonly SyncOpResult[]) => Promise<void>;

/** Wrap a transport so `handler` sees every push response before the engine acts on it. */
export function withPushResults(transport: SyncTransport, handler: PushResultHandler): SyncTransport {
  return {
    pull: (shopId, query) => transport.pull(shopId, query),
    async push(shopId, body) {
      const response = await transport.push(shopId, body);
      await handler(body.ops, response.results);
      return response;
    }
  };
}

export interface PushResultsReport {
  /** Device ids the server merged into an existing SKU. */
  merged: { localId: string; serverId: string }[];
  /** Device ids of items the server refused to add. */
  refused: string[];
}

function skuIdOf(op: SyncOp): string | null {
  const value = op.payload.skuId;
  return typeof value === 'string' ? value : null;
}

/**
 * Re-point a device-made SKU to the id the server kept: remember the alias, move or drop the local row, and rewrite
 * pending ops that still name the device id.
 *
 * Ops the server has already recorded (any final result in this response, e.g. an `updateSku` pushed in the same
 * batch as the merged add) are never rewritten: the server keeps their payload hash, so a changed payload under the
 * same opId would be refused as OP_ID_REUSED if the op had to be pushed again (app killed before `markDone`). They
 * need no rewrite either: the server resolves the device id through its own alias (inventory.sku_alias).
 */
async function repoint(
  tx: LocalDb,
  shopId: string,
  localId: string,
  serverId: string,
  now: string,
  recorded: ReadonlySet<string>
): Promise<void> {
  await tx.execute(
    `INSERT INTO sku_alias (shop_id, local_id, server_id, created_at) VALUES (?, ?, ?, ?)
     ON CONFLICT (shop_id, local_id) DO UPDATE SET server_id = excluded.server_id`,
    [shopId, localId, serverId, now]
  );
  const local = await queryOne(tx, 'SELECT _version FROM shop_sku WHERE shop_id = ? AND id = ?', [shopId, localId]);
  // Only a row that exists solely on this device may be moved; a row with a feed version belongs to the server.
  if (local && asText(local._version) === null) {
    const server = await queryOne(tx, 'SELECT 1 AS x FROM shop_sku WHERE shop_id = ? AND id = ?', [shopId, serverId]);
    if (server) {
      await tx.execute('DELETE FROM shop_sku WHERE shop_id = ? AND id = ?', [shopId, localId]);
    } else {
      // Keep showing the item until the feed delivers the server's row (no version, so any feed version wins).
      await tx.execute('UPDATE shop_sku SET id = ? WHERE shop_id = ? AND id = ?', [serverId, shopId, localId]);
    }
  }
  const pending = await tx.query(
    "SELECT seq, op_id, type, payload FROM outbox WHERE rejected = 0 AND type LIKE 'inventory.%' ORDER BY seq"
  );
  for (const row of pending) {
    const type = asText(row.type) ?? '';
    if (ADD_TYPES.has(type) || recorded.has(asText(row.op_id) ?? '')) continue;
    const payload = JSON.parse(asText(row.payload) ?? '{}') as Record<string, unknown>;
    if (payload.skuId !== localId) continue;
    payload.skuId = serverId;
    await tx.execute('UPDATE outbox SET payload = ? WHERE seq = ?', [JSON.stringify(payload), row.seq ?? null]);
  }
}

/**
 * Apply the local effects of one push response of `shopId`: merged SKU ids are re-pointed, refused adds are marked
 * REJECTED and inactive (kept so the user sees what was refused and why; `discardRejectedItems` removes them).
 */
export async function applyPushResults(
  db: LocalDb,
  shopId: string,
  ops: readonly SyncOp[],
  results: readonly SyncOpResult[],
  now: () => Date = () => new Date()
): Promise<PushResultsReport> {
  const report: PushResultsReport = { merged: [], refused: [] };
  const byId = new Map(results.map((result) => [result.opId, result]));
  for (const op of ops) {
    if (!ADD_TYPES.has(op.type)) continue;
    const result = byId.get(op.opId);
    const localId = skuIdOf(op);
    if (!result || localId === null) continue;
    const refused =
      result.status === 'REJECTED' || (result.status === 'DUPLICATE' && result.originalStatus === 'REJECTED');
    if (refused) {
      report.refused.push(localId);
      continue;
    }
    if (result.status !== 'APPLIED' && result.status !== 'DUPLICATE') continue;
    const parsed = addSkuResultSchema.safeParse(result.result);
    if (parsed.success && parsed.data.merged && parsed.data.skuId !== localId) {
      report.merged.push({ localId, serverId: parsed.data.skuId });
    }
  }
  if (report.merged.length === 0 && report.refused.length === 0) return report;
  const at = now().toISOString();
  const recorded = new Set(results.filter((result) => result.status !== 'RETRY').map((result) => result.opId));
  await db.transaction(async (tx) => {
    for (const { localId, serverId } of report.merged) await repoint(tx, shopId, localId, serverId, at, recorded);
    for (const localId of report.refused) {
      await tx.execute(
        "UPDATE shop_sku SET _local_state = 'REJECTED', active = 0 WHERE shop_id = ? AND id = ? AND _version IS NULL",
        [shopId, localId]
      );
    }
  });
  return report;
}

export interface DiscardRejectedReport {
  /** Refused items removed from the device. */
  items: string[];
  /** Refused outbox ops removed with them. */
  ops: number;
}

/**
 * Remove the shop's refused items (never on the server: REJECTED and no feed version) and the refused outbox ops
 * that name them, once the user has seen them. Pending ops are left alone.
 */
export async function discardRejectedItems(db: LocalDb, shopId: string): Promise<DiscardRejectedReport> {
  return db.transaction(async (tx) => {
    const rows = await tx.query(
      "SELECT id FROM shop_sku WHERE shop_id = ? AND _local_state = 'REJECTED' AND _version IS NULL",
      [shopId]
    );
    const items = rows.map((row) => asText(row.id) ?? '').filter((id) => id !== '');
    if (items.length === 0) return { items, ops: 0 };
    const ids = new Set(items);
    let removed = 0;
    const refused = await tx.query(
      "SELECT seq, payload FROM outbox WHERE rejected = 1 AND type LIKE 'inventory.%' ORDER BY seq"
    );
    for (const row of refused) {
      const payload = JSON.parse(asText(row.payload) ?? '{}') as Record<string, unknown>;
      if (typeof payload.skuId !== 'string' || !ids.has(payload.skuId)) continue;
      removed += (await tx.execute('DELETE FROM outbox WHERE seq = ?', [row.seq ?? null])).changes;
    }
    for (const id of items) {
      await tx.execute("DELETE FROM shop_sku WHERE shop_id = ? AND id = ? AND _local_state = 'REJECTED'", [shopId, id]);
    }
    return { items, ops: removed };
  });
}
