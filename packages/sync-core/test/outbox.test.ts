import { SYNC_LIMITS, syncOpSchema } from '@chemist/contracts';
import { describe, expect, it } from 'vitest';
import {
  MemoryCursorStore,
  MemoryOutboxStore,
  OutboxError,
  compareHlc,
  createHlc,
  createOutbox,
  utf8ByteLength
} from '../src/index.js';

const NODE = '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b';
const T0 = 1_767_225_600_000;

function setup(maxPayloadBytes?: number) {
  const store = new MemoryOutboxStore();
  const clock = createHlc(NODE, () => T0);
  const outbox = createOutbox({ store, clock, ...(maxPayloadBytes !== undefined ? { maxPayloadBytes } : {}) });
  return { store, clock, outbox };
}

async function expectOutboxError(promise: Promise<unknown>, code: string): Promise<void> {
  await expect(promise).rejects.toBeInstanceOf(OutboxError);
  await expect(promise).rejects.toMatchObject({ code });
}

describe('utf8ByteLength', () => {
  it('counts UTF-8 bytes, not UTF-16 code units', () => {
    expect(utf8ByteLength('abc')).toBe(3);
    expect(utf8ByteLength('दवा')).toBe(9);
    expect(utf8ByteLength('💊')).toBe(4);
  });
});

describe('outbox', () => {
  it('creates contract-valid ops with UUIDv7 ids and increasing HLCs', async () => {
    const { outbox, store } = setup();
    const a = await outbox.enqueue('shop.updateProfile', { name: 'Sharma Medical' });
    const b = await outbox.enqueue('shop.updateProfile', { name: 'Sharma Medical Store' });
    expect(syncOpSchema.safeParse(a).success).toBe(true);
    expect(a.opId).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7/);
    expect(a.opId).not.toBe(b.opId);
    expect(compareHlc(a.hlc, b.hlc)).toBe(-1);
    expect(await store.count()).toBe(2);
  });

  it('keeps FIFO order, including for calls that are not awaited one by one', async () => {
    const { outbox, store } = setup();
    const ops = await Promise.all(Array.from({ length: 25 }, (_, i) => outbox.enqueue('test.op', { i })));
    const pending = await store.listPending(100);
    expect(pending.map((op) => op.payload.i)).toEqual(Array.from({ length: 25 }, (_, i) => i));
    expect(pending.map((op) => op.opId)).toEqual(ops.map((op) => op.opId));
    const hlcs = pending.map((op) => op.hlc);
    expect([...hlcs].sort()).toEqual(hlcs);
    expect((await store.listPending(3)).map((op) => op.payload.i)).toEqual([0, 1, 2]);
    expect(await store.listPending(0)).toEqual([]);
  });

  it('stores a JSON copy: undefined fields dropped, later caller mutations ignored', async () => {
    const { outbox, store } = setup();
    const payload: Record<string, unknown> = { name: 'A', gone: undefined, nested: { x: 1 } };
    await outbox.enqueue('test.op', payload);
    payload.name = 'changed';
    (payload.nested as { x: number }).x = 2;
    const [op] = await store.listPending(1);
    expect(op!.payload).toEqual({ name: 'A', nested: { x: 1 } });
    op!.payload.name = 'mutated from outside';
    expect((await store.listPending(1))[0]!.payload.name).toBe('A');
  });

  it('accepts a payload exactly at the size limit and rejects one byte more', async () => {
    const { outbox, store } = setup();
    const overhead = utf8ByteLength(JSON.stringify({ s: '' }));
    const exact = { s: 'a'.repeat(SYNC_LIMITS.maxPayloadBytes - overhead) };
    await outbox.enqueue('test.op', exact);
    await expectOutboxError(
      outbox.enqueue('test.op', { s: 'a'.repeat(SYNC_LIMITS.maxPayloadBytes - overhead + 1) }),
      'PAYLOAD_TOO_LARGE'
    );
    expect(await store.count()).toBe(1);
  });

  it('measures multi-byte characters in bytes', async () => {
    const { outbox } = setup();
    // 6000 Devanagari letters = 18,000 bytes, over 16 KiB although only 6000 UTF-16 units.
    await expectOutboxError(outbox.enqueue('test.op', { s: 'द'.repeat(6000) }), 'PAYLOAD_TOO_LARGE');
  });

  it('honours a lower configured limit but never a higher one', async () => {
    await expectOutboxError(setup(10).outbox.enqueue('test.op', { s: 'more than ten' }), 'PAYLOAD_TOO_LARGE');
    const big = setup(10 * SYNC_LIMITS.maxPayloadBytes);
    await expectOutboxError(
      big.outbox.enqueue('test.op', { s: 'a'.repeat(SYNC_LIMITS.maxPayloadBytes) }),
      'PAYLOAD_TOO_LARGE'
    );
  });

  it('rejects bad types and payloads without consuming the queue', async () => {
    const { outbox, store } = setup();
    await expectOutboxError(outbox.enqueue('', {}), 'INVALID_TYPE');
    await expectOutboxError(outbox.enqueue('x'.repeat(65), {}), 'INVALID_TYPE');
    await expectOutboxError(outbox.enqueue('t', {}), 'INVALID_TYPE');
    await expectOutboxError(outbox.enqueue('shop.update\u0000Profile', {}), 'INVALID_TYPE');
    await expectOutboxError(outbox.enqueue('test.op', [] as unknown as Record<string, unknown>), 'INVALID_PAYLOAD');
    await expectOutboxError(outbox.enqueue('test.op', null as unknown as Record<string, unknown>), 'INVALID_PAYLOAD');
    await expectOutboxError(
      outbox.enqueue('test.op', new Date() as unknown as Record<string, unknown>),
      'INVALID_PAYLOAD'
    );
    await expectOutboxError(outbox.enqueue('test.op', { n: 10n }), 'INVALID_PAYLOAD');
    const cyclic: Record<string, unknown> = {};
    cyclic.self = cyclic;
    await expectOutboxError(outbox.enqueue('test.op', cyclic), 'INVALID_PAYLOAD');
    await outbox.enqueue('test.op', Object.assign(Object.create(null) as Record<string, unknown>, { ok: true }));
    expect(await store.count()).toBe(1);
  });

  it('surfaces a store failure and keeps working afterwards', async () => {
    const store = new MemoryOutboxStore();
    let fail = true;
    const flaky = Object.assign(Object.create(store) as MemoryOutboxStore, {
      add: async (op: Parameters<MemoryOutboxStore['add']>[0]) => {
        if (fail) throw new Error('disk full');
        return store.add(op);
      }
    });
    const outbox = createOutbox({ store: flaky, clock: createHlc(NODE, () => T0) });
    await expect(outbox.enqueue('test.op', {})).rejects.toThrow('disk full');
    fail = false;
    await outbox.enqueue('test.op', {});
    expect(await store.count()).toBe(1);
  });
});

describe('MemoryOutboxStore', () => {
  it('refuses duplicate opIds', async () => {
    const { outbox, store } = setup();
    const op = await outbox.enqueue('test.op', {});
    await expect(store.add(op)).rejects.toMatchObject({ code: 'DUPLICATE_OP' });
  });

  it('markDone removes ops and ignores unknown ids', async () => {
    const { outbox, store } = setup();
    const a = await outbox.enqueue('test.op', { i: 1 });
    await outbox.enqueue('test.op', { i: 2 });
    await store.markDone([a.opId, '00000000-0000-7000-8000-000000000000']);
    expect((await store.listPending(10)).map((op) => op.payload.i)).toEqual([2]);
  });

  it('markRejected keeps the op out of the pending queue but visible with its reason', async () => {
    const { outbox, store } = setup();
    const a = await outbox.enqueue('test.op', { i: 1 });
    const b = await outbox.enqueue('test.op', { i: 2 });
    await store.markRejected(a.opId, 'VALIDATION_FAILED', 'name too long');
    await store.markRejected(a.opId, 'FORBIDDEN', 'second call is ignored');
    await store.markRejected('00000000-0000-7000-8000-000000000000', undefined, undefined);
    expect((await store.listPending(10)).map((op) => op.opId)).toEqual([b.opId]);
    expect(await store.count()).toBe(1);
    expect(await store.listRejected()).toEqual([{ op: a, code: 'VALIDATION_FAILED', message: 'name too long' }]);
    await store.markDone([a.opId]);
    expect(await store.listRejected()).toEqual([]);
  });
});

describe('MemoryCursorStore', () => {
  it('stores one cursor per shop', async () => {
    const cursors = new MemoryCursorStore();
    expect(await cursors.get('s1')).toBeUndefined();
    await cursors.set('s1', 'abc');
    await cursors.set('s2', 'xyz');
    expect(await cursors.get('s1')).toBe('abc');
    expect(await cursors.get('s2')).toBe('xyz');
    await cursors.clear('s1');
    expect(await cursors.get('s1')).toBeUndefined();
    expect(await cursors.get('s2')).toBe('xyz');
  });
});
