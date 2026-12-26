import { syncOpSchema } from '@chemist/contracts';
import {
  MemoryCursorStore,
  MemoryOutboxStore,
  OutboxError,
  compareHlc,
  createHlc,
  createOutbox,
  type CursorStore,
  type OutboxStore
} from '@chemist/sync-core';
import { describe, expect, it } from 'vitest';
import {
  SqliteCursorStore,
  SqliteOutboxStore,
  createLocalOutbox,
  enqueueInTransaction,
  readLastHlc
} from '../src/index.js';
import { ADAPTERS, DEVICE, T0, faultyDb, openMigrated } from './helpers.js';

/**
 * The same expectations sync-core's tests put on its memory stores, run against the memory stores (as the
 * reference) and the SQLite stores on both adapters. A SQLite store passes only if it behaves exactly the same.
 */
interface StoreFactory {
  name: string;
  outbox(): Promise<OutboxStore>;
  cursors(): Promise<CursorStore>;
}

const FACTORIES: StoreFactory[] = [
  {
    name: 'memory (reference)',
    outbox: async () => new MemoryOutboxStore(),
    cursors: async () => new MemoryCursorStore()
  },
  ...ADAPTERS.map((adapter) => ({
    name: `sqlite on ${adapter.name}`,
    outbox: async () => new SqliteOutboxStore(await openMigrated(adapter)),
    cursors: async () => new SqliteCursorStore(await openMigrated(adapter))
  }))
];

describe.each(FACTORIES)('OutboxStore contract: $name', (factory) => {
  async function setup() {
    const store = await factory.outbox();
    const outbox = createOutbox({ store, clock: createHlc(DEVICE, () => T0) });
    return { store, outbox };
  }

  it('creates contract-valid ops with increasing HLCs', async () => {
    const { outbox, store } = await setup();
    const a = await outbox.enqueue('shop.updateProfile', { name: 'Sharma Medical' });
    const b = await outbox.enqueue('shop.updateProfile', { name: 'Sharma Medical Store' });
    expect(syncOpSchema.safeParse(a).success).toBe(true);
    expect(compareHlc(a.hlc, b.hlc)).toBe(-1);
    expect(await store.count()).toBe(2);
    expect(await store.listPending(10)).toEqual([a, b]);
  });

  it('keeps FIFO order, including for calls that are not awaited one by one', async () => {
    const { outbox, store } = await setup();
    const ops = await Promise.all(Array.from({ length: 25 }, (_, i) => outbox.enqueue('test.op', { i })));
    const pending = await store.listPending(100);
    expect(pending.map((op) => op.payload.i)).toEqual(Array.from({ length: 25 }, (_, i) => i));
    expect(pending.map((op) => op.opId)).toEqual(ops.map((op) => op.opId));
    const hlcs = pending.map((op) => op.hlc);
    expect([...hlcs].sort()).toEqual(hlcs);
    expect((await store.listPending(3)).map((op) => op.payload.i)).toEqual([0, 1, 2]);
    expect(await store.listPending(0)).toEqual([]);
  });

  it('stores a copy: later caller mutations are ignored, Unicode survives', async () => {
    const { outbox, store } = await setup();
    const payload: Record<string, unknown> = { name: 'शर्मा मेडिकल 💊', gone: undefined, nested: { x: 1 } };
    await outbox.enqueue('test.op', payload);
    payload.name = 'changed';
    (payload.nested as { x: number }).x = 2;
    const [op] = await store.listPending(1);
    expect(op!.payload).toEqual({ name: 'शर्मा मेडिकल 💊', nested: { x: 1 } });
    op!.payload.name = 'mutated from outside';
    expect((await store.listPending(1))[0]!.payload.name).toBe('शर्मा मेडिकल 💊');
  });

  it('refuses duplicate opIds', async () => {
    const { outbox, store } = await setup();
    const op = await outbox.enqueue('test.op', {});
    const error = await store.add(op).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(OutboxError);
    expect(error).toMatchObject({ code: 'DUPLICATE_OP' });
    expect(await store.count()).toBe(1);
  });

  it('markDone removes ops and ignores unknown ids', async () => {
    const { outbox, store } = await setup();
    const a = await outbox.enqueue('test.op', { i: 1 });
    await outbox.enqueue('test.op', { i: 2 });
    await store.markDone([a.opId, '00000000-0000-7000-8000-000000000000']);
    expect((await store.listPending(10)).map((op) => op.payload.i)).toEqual([2]);
    await store.markDone([]);
    expect(await store.count()).toBe(1);
  });

  it('markRejected keeps the op out of the pending queue but visible with its reason', async () => {
    const { outbox, store } = await setup();
    const a = await outbox.enqueue('test.op', { i: 1 });
    const b = await outbox.enqueue('test.op', { i: 2 });
    await store.markRejected(a.opId, 'VALIDATION_FAILED', 'name too long');
    await store.markRejected(a.opId, 'FORBIDDEN', 'second call is ignored');
    await store.markRejected('00000000-0000-7000-8000-000000000000', undefined, undefined);
    expect((await store.listPending(10)).map((op) => op.opId)).toEqual([b.opId]);
    expect(await store.count()).toBe(1);
    expect(await store.listRejected()).toEqual([{ op: a, code: 'VALIDATION_FAILED', message: 'name too long' }]);
    await store.markRejected(b.opId, undefined, undefined);
    expect((await store.listRejected())[1]).toEqual({ op: b, code: undefined, message: undefined });
    await store.markDone([a.opId]);
    expect((await store.listRejected()).map((r) => r.op.opId)).toEqual([b.opId]);
  });
});

describe.each(FACTORIES)('CursorStore contract: $name', (factory) => {
  it('stores one cursor per shop', async () => {
    const cursors = await factory.cursors();
    expect(await cursors.get('s1')).toBeUndefined();
    await cursors.set('s1', 'abc');
    await cursors.set('s2', 'xyz');
    await cursors.set('s1', 'abd');
    expect(await cursors.get('s1')).toBe('abd');
    expect(await cursors.get('s2')).toBe('xyz');
    await cursors.clear('s1');
    expect(await cursors.get('s1')).toBeUndefined();
    expect(await cursors.get('s2')).toBe('xyz');
  });
});

describe.each(ADAPTERS)('SQLite outbox specifics on $name', (adapter) => {
  it('survives reopening: ops are durable in the database', async () => {
    const db = await openMigrated(adapter);
    const outbox = createOutbox({ store: new SqliteOutboxStore(db), clock: createHlc(DEVICE, () => T0) });
    const op = await outbox.enqueue('test.op', { i: 1 });
    expect(await new SqliteOutboxStore(db).listPending(5)).toEqual([op]);
  });

  it('enqueueInTransaction commits or rolls back with the surrounding write, and saves the last HLC', async () => {
    const db = await openMigrated(adapter);
    const clock = createHlc(DEVICE, () => T0);
    await expect(
      db.transaction(async (tx) => {
        await enqueueInTransaction(tx, clock, 'test.op', { i: 1 });
        throw new Error('the write failed');
      })
    ).rejects.toThrow('the write failed');
    expect(await new SqliteOutboxStore(db).count()).toBe(0);
    const op = await db.transaction((tx) => enqueueInTransaction(tx, clock, 'test.op', { i: 2 }));
    expect(await readLastHlc(db)).toBe(op.hlc);
  });

  it('createLocalOutbox orders ops by HLC and storage position together', async () => {
    const db = await openMigrated(adapter);
    const outbox = createLocalOutbox(
      db,
      createHlc(DEVICE, () => T0)
    );
    await Promise.all(Array.from({ length: 10 }, (_, i) => outbox.enqueue('test.op', { i })));
    const pending = await new SqliteOutboxStore(db).listPending(20);
    expect(pending.map((op) => op.payload.i)).toEqual([...Array(10).keys()]);
    expect(pending.map((op) => op.hlc)).toEqual(pending.map((op) => op.hlc).sort());
  });

  it('markDone of several ids is one transaction', async () => {
    const db = await openMigrated(adapter);
    const outbox = createOutbox({ store: new SqliteOutboxStore(db), clock: createHlc(DEVICE, () => T0) });
    const a = await outbox.enqueue('test.op', { i: 1 });
    const b = await outbox.enqueue('test.op', { i: 2 });
    let deletes = 0;
    const faulty = new SqliteOutboxStore(
      faultyDb(db, (sql) => sql.startsWith('DELETE FROM outbox') && ++deletes === 2)
    );
    await expect(faulty.markDone([a.opId, b.opId])).rejects.toThrow('injected');
    expect(await new SqliteOutboxStore(db).count()).toBe(2);
  });
});
