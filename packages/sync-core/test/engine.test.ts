import {
  SYNC_LIMITS,
  type ErrorCode,
  type SyncChange,
  type SyncOp,
  type SyncOpResult,
  type SyncPullQuery,
  type SyncPullResponse,
  type SyncPushBody,
  type SyncPushResponse
} from '@chemist/contracts';
import { describe, expect, it } from 'vitest';
import {
  MemoryCursorStore,
  MemoryOutboxStore,
  SyncHttpError,
  SyncProtocolError,
  backoffDelay,
  createHlc,
  createOutbox,
  createFetchTransport,
  createSyncEngine,
  utf8ByteLength,
  type OutboxStore,
  type SyncEngineOptions,
  type SyncTransport
} from '../src/index.js';

const SHOP = '0190a1b2-0000-7000-8000-00000000aaaa';
const DEVICE = '0190a1b2-0000-7000-8000-00000000bbbb';
const T0 = 1_767_225_600_000;
const SERVER_TIME = '2026-12-24T10:00:00.000Z';

type Decision = 'APPLIED' | 'REJECTED' | 'RETRY';

/** In-memory server: idempotent push by opId, and a change feed paged by an index cursor. */
class FakeServer implements SyncTransport {
  readonly outcomes = new Map<string, { status: 'APPLIED' | 'REJECTED'; type: string }>();
  readonly appliedOrder: string[] = [];
  readonly pushBodies: SyncPushBody[] = [];
  readonly pullQueries: SyncPullQuery[] = [];
  readonly log: string[] = [];
  feed: SyncChange[] = [];
  decide: (op: SyncOp) => Decision = () => 'APPLIED';
  /** Apply the next push, then fail as if the response was lost. */
  loseNextResponse = false;
  /** Replace the push response (after the server has applied the ops). */
  tamper: ((results: SyncOpResult[], body: SyncPushBody) => SyncOpResult[]) | null = null;
  pushErrors: unknown[] = [];
  pullErrors: unknown[] = [];
  pullOverride: ((query: SyncPullQuery) => SyncPullResponse) | null = null;

  async push(shopId: string, body: SyncPushBody): Promise<SyncPushResponse> {
    expect(shopId).toBe(SHOP);
    this.log.push('push');
    this.pushBodies.push(structuredClone(body));
    const error = this.pushErrors.shift();
    if (error !== undefined) throw error;
    let results: SyncOpResult[] = body.ops.map((op) => {
      const seen = this.outcomes.get(op.opId);
      if (seen) {
        return seen.status === 'REJECTED'
          ? { opId: op.opId, status: 'DUPLICATE', originalStatus: 'REJECTED', code: 'VALIDATION_FAILED' }
          : { opId: op.opId, status: 'DUPLICATE', originalStatus: 'APPLIED' };
      }
      const decision = this.decide(op);
      if (decision === 'RETRY') return { opId: op.opId, status: 'RETRY' };
      this.outcomes.set(op.opId, { status: decision, type: op.type });
      if (decision === 'APPLIED') {
        this.appliedOrder.push(op.opId);
        return { opId: op.opId, status: 'APPLIED' };
      }
      return { opId: op.opId, status: 'REJECTED', code: 'VALIDATION_FAILED', message: 'bad name' };
    });
    if (this.loseNextResponse) {
      this.loseNextResponse = false;
      throw new TypeError('Failed to fetch');
    }
    if (this.tamper) results = this.tamper(results, body);
    return { results, serverTime: SERVER_TIME };
  }

  async pull(shopId: string, query: SyncPullQuery): Promise<SyncPullResponse> {
    expect(shopId).toBe(SHOP);
    this.log.push('pull');
    this.pullQueries.push({ ...query });
    const error = this.pullErrors.shift();
    if (error !== undefined) throw error;
    if (this.pullOverride) return this.pullOverride(query);
    const start = query.cursor ? Number(query.cursor.slice(1)) : 0;
    const changes = this.feed.slice(start, start + query.limit);
    const next = start + changes.length;
    return { changes, cursor: `c${next}`, hasMore: next < this.feed.length, serverTime: SERVER_TIME };
  }
}

function makeChanges(count: number, from = 0): SyncChange[] {
  return Array.from({ length: count }, (_, i) => ({
    entity: 'shop',
    id: `row-${from + i}`,
    version: String(from + i + 1),
    op: 'UPSERT',
    data: { n: from + i }
  }));
}

function setup(overrides: Partial<SyncEngineOptions> = {}) {
  const server = new FakeServer();
  const store = new MemoryOutboxStore();
  const cursors = new MemoryCursorStore();
  const outbox = createOutbox({ store, clock: createHlc(DEVICE, () => T0) });
  const applied: SyncChange[][] = [];
  const engine = createSyncEngine({
    shopId: SHOP,
    deviceId: DEVICE,
    outbox: store,
    cursors,
    transport: server,
    applyChanges: async (changes) => {
      server.log.push('apply');
      applied.push(changes);
    },
    random: () => 0.5,
    ...overrides
  });
  const enqueueMany = async (n: number, payload: (i: number) => Record<string, unknown> = (i) => ({ i })) => {
    const ops: SyncOp[] = [];
    for (let i = 0; i < n; i += 1) ops.push(await outbox.enqueue('shop.updateProfile', payload(i)));
    return ops;
  };
  return { server, store, cursors, outbox, engine, applied, enqueueMany };
}

describe('createSyncEngine', () => {
  it('validates its configuration', () => {
    const base = {
      shopId: SHOP,
      deviceId: DEVICE,
      outbox: new MemoryOutboxStore(),
      cursors: new MemoryCursorStore(),
      transport: new FakeServer(),
      applyChanges: async () => undefined
    };
    expect(() => createSyncEngine({ ...base, deviceId: 'phone-1' })).toThrow(TypeError);
    expect(() => createSyncEngine({ ...base, shopId: '' })).toThrow(TypeError);
    expect(() => createSyncEngine(base)).not.toThrow();
  });
});

describe('push', () => {
  it('happy path: pushes in order, then pulls, and reports a clean round', async () => {
    const { server, store, cursors, engine, applied, enqueueMany } = setup({ appVersion: '1.2.3' });
    const ops = await enqueueMany(3);
    server.feed = makeChanges(2);
    const report = await engine.syncOnce();
    expect(report).toEqual({ pushed: 3, rejected: 0, retried: 0, pulled: 2, pages: 1, hasMore: false, pendingOps: 0 });
    expect(server.appliedOrder).toEqual(ops.map((op) => op.opId));
    expect(server.pushBodies[0]).toMatchObject({ deviceId: DEVICE, appVersion: '1.2.3' });
    expect(server.log).toEqual(['push', 'pull', 'apply']);
    expect(applied).toEqual([server.feed]);
    expect(await cursors.get(SHOP)).toBe('c2');
    expect(await store.count()).toBe(0);
  });

  it('skips the push request when the outbox is empty and omits appVersion when not set', async () => {
    const { server, engine, enqueueMany } = setup();
    await engine.syncOnce();
    expect(server.log).toEqual(['pull']);
    await enqueueMany(1);
    await engine.syncOnce();
    expect(server.pushBodies[0]).not.toHaveProperty('appVersion');
  });

  it(`splits into batches of ${SYNC_LIMITS.maxOpsPerPush}, oldest first`, async () => {
    const { server, engine, enqueueMany } = setup();
    const ops = await enqueueMany(250);
    const report = await engine.syncOnce();
    expect(server.pushBodies.map((b) => b.ops.length)).toEqual([100, 100, 50]);
    expect(server.pushBodies.flatMap((b) => b.ops.map((op) => op.opId))).toEqual(ops.map((op) => op.opId));
    expect(report.pushed).toBe(250);
    expect(report.pendingOps).toBe(0);
  });

  it('keeps each push request under the body-size limit (100 x 16 KiB would exceed the 1 MiB API limit)', async () => {
    const { server, engine, enqueueMany } = setup();
    const overhead = utf8ByteLength(JSON.stringify({ s: '' }));
    const ops = await enqueueMany(100, () => ({ s: 'x'.repeat(SYNC_LIMITS.maxPayloadBytes - overhead) }));
    const report = await engine.syncOnce();
    expect(report.pushed).toBe(100);
    expect(server.pushBodies.length).toBeGreaterThan(1);
    for (const body of server.pushBodies) expect(utf8ByteLength(JSON.stringify(body))).toBeLessThanOrEqual(1_000_000);
    expect(server.appliedOrder).toEqual(ops.map((op) => op.opId));
  });

  it('still sends one op when a single op is bigger than maxPushBytes', async () => {
    const { server, engine, enqueueMany } = setup({ maxPushBytes: 10 });
    await enqueueMany(3);
    const report = await engine.syncOnce();
    expect(server.pushBodies.map((b) => b.ops.length)).toEqual([1, 1, 1]);
    expect(report.pushed).toBe(3);
  });

  it('treats DUPLICATE (originally APPLIED) as done', async () => {
    const { server, engine, enqueueMany } = setup();
    const [op] = await enqueueMany(1);
    server.outcomes.set(op!.opId, { status: 'APPLIED', type: op!.type });
    const report = await engine.syncOnce();
    expect(report).toMatchObject({ pushed: 1, rejected: 0, pendingOps: 0 });
  });

  it('treats DUPLICATE of an earlier REJECTED as rejected, so the user still sees it', async () => {
    const { server, store, engine, enqueueMany } = setup();
    const [op] = await enqueueMany(1);
    server.outcomes.set(op!.opId, { status: 'REJECTED', type: op!.type });
    const report = await engine.syncOnce();
    expect(report).toMatchObject({ pushed: 0, rejected: 1, pendingOps: 0 });
    expect(await store.listRejected()).toEqual([{ op, code: 'VALIDATION_FAILED', message: undefined }]);
  });

  it('keeps REJECTED ops for the user and carries on with the rest', async () => {
    const { server, store, engine, enqueueMany } = setup();
    const ops = await enqueueMany(150);
    const bad = new Set([ops[3]!.opId, ops[120]!.opId]);
    server.decide = (op) => (bad.has(op.opId) ? 'REJECTED' : 'APPLIED');
    const report = await engine.syncOnce();
    expect(report).toMatchObject({ pushed: 148, rejected: 2, retried: 0, pendingOps: 0 });
    expect(report.error).toBeUndefined();
    expect(report.retryInMs).toBeUndefined();
    const rejected = await store.listRejected();
    expect(rejected.map((r) => r.op.opId)).toEqual([ops[3]!.opId, ops[120]!.opId]);
    expect(rejected[0]).toMatchObject({ code: 'VALIDATION_FAILED', message: 'bad name' });
    // Rejected ops are never pushed again.
    await engine.syncOnce();
    expect(server.pushBodies).toHaveLength(2);
  });

  it('RETRY keeps the op pending, stops later batches, and resends it first next round', async () => {
    const { server, store, engine, enqueueMany } = setup();
    const ops = await enqueueMany(150);
    server.decide = (op) => (op.opId === ops[10]!.opId ? 'RETRY' : 'APPLIED');
    server.feed = makeChanges(1);
    const first = await engine.syncOnce();
    expect(server.pushBodies).toHaveLength(1);
    expect(first).toMatchObject({ pushed: 99, retried: 1, pendingOps: 51, pulled: 1 });
    expect(first.error).toBeUndefined();
    expect(first.retryInMs).toBeGreaterThanOrEqual(0);
    expect(first.retryInMs).toBeLessThan(1000);
    const pending = await store.listPending(100);
    expect(pending.map((op) => op.opId)).toEqual([ops[10]!.opId, ...ops.slice(100).map((op) => op.opId)]);

    server.decide = () => 'APPLIED';
    const second = await engine.syncOnce();
    expect(server.pushBodies[1]!.ops[0]!.opId).toBe(ops[10]!.opId);
    expect(second).toMatchObject({ pushed: 51, retried: 0, pendingOps: 0 });
    expect(second.retryInMs).toBeUndefined();
  });

  it('lost response: the server applied it, the next round gets DUPLICATE and marks it done', async () => {
    const { server, store, engine, enqueueMany } = setup();
    const ops = await enqueueMany(3);
    server.loseNextResponse = true;
    const first = await engine.syncOnce();
    expect(first.error).toMatchObject({ kind: 'NETWORK', phase: 'push', retryable: true });
    expect(first.retryInMs).toBeDefined();
    expect(first).toMatchObject({ pushed: 0, pendingOps: 3, pages: 0 });
    expect(await store.count()).toBe(3);

    const second = await engine.syncOnce();
    expect(second).toMatchObject({ pushed: 3, pendingOps: 0 });
    expect(second.error).toBeUndefined();
    expect(server.appliedOrder).toEqual(ops.map((op) => op.opId)); // applied exactly once
  });

  it.each<[string, (results: SyncOpResult[], body: SyncPushBody) => SyncOpResult[]]>([
    ['a result is missing', (r) => r.slice(1)],
    ['an extra result', (r) => [...r, { opId: '0190a1b2-0000-7000-8000-000000000999', status: 'APPLIED' }]],
    [
      'a result for an op not sent',
      (r) => [{ opId: '0190a1b2-0000-7000-8000-000000000999', status: 'APPLIED' }, ...r.slice(1)]
    ],
    ['the same op twice', (r) => [r[0]!, r[0]!, ...r.slice(2)]],
    ['no results at all', () => []],
    ['results not an array', () => undefined as unknown as SyncOpResult[]]
  ])('marks nothing done when %s', async (_name, tamper) => {
    const { server, store, engine, enqueueMany } = setup();
    await enqueueMany(3);
    server.tamper = tamper;
    const report = await engine.syncOnce();
    expect(report.error).toMatchObject({ kind: 'PROTOCOL', phase: 'push', retryable: true });
    expect(report.retryInMs).toBeDefined();
    expect(report).toMatchObject({ pushed: 0, pendingOps: 3, pages: 0 });
    expect(await store.count()).toBe(3);
    expect(await store.listRejected()).toEqual([]);
  });

  it('accepts results in any order as long as they match the batch', async () => {
    const { server, engine, enqueueMany } = setup();
    await enqueueMany(5);
    server.tamper = (r) => [...r].reverse();
    expect(await engine.syncOnce()).toMatchObject({ pushed: 5, pendingOps: 0 });
  });

  it('stops if the outbox keeps returning ops it was told are done', async () => {
    const real = new MemoryOutboxStore();
    const stuck: OutboxStore = {
      add: (op) => real.add(op),
      listPending: (limit) => real.listPending(limit),
      markDone: async () => undefined,
      markRejected: (id, code, message) => real.markRejected(id, code, message),
      count: () => real.count(),
      listRejected: () => real.listRejected()
    };
    const { server, engine, outbox } = (() => {
      const s = setup({ outbox: stuck });
      return { ...s, outbox: createOutbox({ store: real, clock: createHlc(DEVICE, () => T0) }) };
    })();
    await outbox.enqueue('test.op', {});
    const report = await engine.syncOnce();
    expect(report.error).toMatchObject({ kind: 'STORAGE', phase: 'push', retryable: true });
    expect(server.pushBodies).toHaveLength(1);
  });

  it('reports a storage failure instead of throwing', async () => {
    const broken: OutboxStore = {
      add: async () => undefined,
      listPending: async () => {
        throw new Error('SQLITE_BUSY');
      },
      markDone: async () => undefined,
      markRejected: async () => undefined,
      count: async () => {
        throw new Error('SQLITE_BUSY');
      },
      listRejected: async () => []
    };
    const { engine } = setup({ outbox: broken });
    const report = await engine.syncOnce();
    expect(report.error).toEqual({ kind: 'STORAGE', phase: 'push', retryable: true, message: 'local storage failed' });
    expect(report.pendingOps).toBeUndefined();
    expect(report.retryInMs).toBeDefined();
  });
});

describe('pull', () => {
  it('pulls repeatedly while hasMore, saving the cursor after each applied page', async () => {
    const cursorWrites: string[] = [];
    const cursors = new MemoryCursorStore();
    const tracking = {
      get: (shop: string) => cursors.get(shop),
      set: async (shop: string, cursor: string) => {
        cursorWrites.push(cursor);
        await cursors.set(shop, cursor);
      },
      clear: (shop: string) => cursors.clear(shop)
    };
    const { server, engine, applied } = setup({ cursors: tracking, pullLimit: 200 });
    server.feed = makeChanges(450);
    const report = await engine.syncOnce();
    expect(report).toMatchObject({ pulled: 450, pages: 3, hasMore: false });
    expect(applied.map((page) => page.length)).toEqual([200, 200, 50]);
    expect(server.pullQueries.map((q) => q.cursor)).toEqual([undefined, 'c200', 'c400']);
    expect(server.pullQueries.every((q) => q.deviceId === DEVICE && q.limit === 200)).toBe(true);
    expect(cursorWrites).toEqual(['c200', 'c400', 'c450']);
    // Nothing new: one page, no apply call, no cursor write.
    const again = await engine.syncOnce();
    expect(again).toMatchObject({ pulled: 0, pages: 1 });
    expect(applied).toHaveLength(3);
    expect(cursorWrites).toHaveLength(3);
  });

  it('clamps the pull limit to the contract range', async () => {
    const big = setup({ pullLimit: 10_000 });
    await big.engine.syncOnce();
    expect(big.server.pullQueries[0]!.limit).toBe(SYNC_LIMITS.maxPullLimit);
    const small = setup({ pullLimit: 0 });
    await small.engine.syncOnce();
    expect(small.server.pullQueries[0]!.limit).toBe(1);
    const dflt = setup();
    await dflt.engine.syncOnce();
    expect(dflt.server.pullQueries[0]!.limit).toBe(SYNC_LIMITS.defaultPullLimit);
  });

  it('a crash in applyChanges does not advance the cursor; the page is pulled again', async () => {
    let failOnCall = 2;
    let calls = 0;
    const seen: SyncChange[][] = [];
    const { server, cursors, engine } = setup({
      pullLimit: 100,
      applyChanges: async (changes) => {
        calls += 1;
        seen.push(changes);
        if (calls === failOnCall) throw new Error('disk I/O error');
      }
    });
    server.feed = makeChanges(250);
    const first = await engine.syncOnce();
    expect(first.error).toEqual({ kind: 'APPLY', phase: 'pull', retryable: true, message: 'applying changes failed' });
    expect(first).toMatchObject({ pulled: 100, pages: 2 });
    expect(await cursors.get(SHOP)).toBe('c100');

    failOnCall = -1;
    const second = await engine.syncOnce();
    expect(second.error).toBeUndefined();
    expect(second.pulled).toBe(150);
    expect(seen[2]).toEqual(seen[1]); // the failed page is delivered again, not skipped
    expect(await cursors.get(SHOP)).toBe('c250');
  });

  it('hands changes for entities it does not know to applyChanges and advances the cursor (newer server)', async () => {
    // Through the real fetch transport, so the wire contract itself is exercised.
    const page = {
      changes: [
        { entity: 'shop', id: 'row-1', version: '1', op: 'UPSERT', data: { n: 1 } },
        { entity: 'stock_batch', id: 'b-1', version: '2', op: 'UPSERT', data: { qty: 3 } }
      ],
      cursor: 'c2',
      hasMore: false,
      serverTime: SERVER_TIME
    };
    const transport = createFetchTransport({
      baseUrl: 'https://api.test',
      getAccessToken: () => 'token',
      fetch: async () => ({
        ok: true,
        status: 200,
        headers: { get: () => null },
        text: async () => JSON.stringify(page)
      })
    });
    const { engine, applied, cursors } = setup({ transport });
    const report = await engine.syncOnce();
    expect(report.error).toBeUndefined();
    expect(report).toMatchObject({ pulled: 2, pages: 1 });
    expect(applied).toEqual([page.changes]);
    expect(await cursors.get(SHOP)).toBe('c2');
  });

  it('stops at maxPullPages and reports hasMore', async () => {
    const { server, engine } = setup({ pullLimit: 10, maxPullPages: 2 });
    server.feed = makeChanges(50);
    const report = await engine.syncOnce();
    expect(report).toMatchObject({ pages: 2, pulled: 20, hasMore: true });
    expect(report.error).toBeUndefined();
  });

  it('stops when the server says hasMore but the cursor does not move', async () => {
    const { server, engine } = setup();
    server.pullOverride = () => ({ changes: makeChanges(1), cursor: 'same', hasMore: true, serverTime: SERVER_TIME });
    const report = await engine.syncOnce();
    expect(report.pages).toBe(2);
    expect(report.error).toMatchObject({ kind: 'PROTOCOL', phase: 'pull', retryable: true });
  });

  it.each(['', 'has space', 'a'.repeat(65)])(
    'refuses response cursor %j before applying anything (custom transports included)',
    async (bad) => {
      const { server, cursors, engine, applied } = setup();
      server.pullOverride = () => ({ changes: makeChanges(2), cursor: bad, hasMore: false, serverTime: SERVER_TIME });
      const report = await engine.syncOnce();
      expect(report.error).toMatchObject({ kind: 'PROTOCOL', phase: 'pull', retryable: true });
      expect(applied).toEqual([]);
      expect(await cursors.get(SHOP)).toBeUndefined();
    }
  );

  it('INVALID_CURSOR clears the stored cursor; the next round pulls from the start', async () => {
    const { server, cursors, engine, applied } = setup({ pullLimit: 100 });
    server.feed = makeChanges(150);
    await engine.syncOnce();
    expect(await cursors.get(SHOP)).toBe('c150');

    server.pullErrors.push(new SyncHttpError({ status: 400, code: 'INVALID_CURSOR' }));
    const failed = await engine.syncOnce();
    expect(failed.error).toEqual({
      kind: 'HTTP',
      phase: 'pull',
      retryable: true,
      status: 400,
      code: 'INVALID_CURSOR',
      message: 'pull cursor was refused; it has been reset'
    });
    expect(failed.retryInMs).toBeDefined();
    expect(failed.authError).toBeUndefined();
    expect(await cursors.get(SHOP)).toBeUndefined();

    const resync = await engine.syncOnce();
    expect(resync.error).toBeUndefined();
    expect(server.pullQueries.at(-2)).not.toHaveProperty('cursor');
    expect(resync).toMatchObject({ pulled: 150, pages: 2 });
    expect(applied.slice(-2).flat()).toEqual(server.feed); // re-applied; versions make this harmless
    expect(await cursors.get(SHOP)).toBe('c150');
  });

  it('INVALID_CURSOR with a failing cursor store reports a storage error', async () => {
    const { server, engine } = setup({
      cursors: {
        get: async () => 'c1',
        set: async () => undefined,
        clear: async () => {
          throw new Error('SQLITE_BUSY');
        }
      }
    });
    server.pullErrors.push(new SyncHttpError({ status: 400, code: 'INVALID_CURSOR' }));
    const report = await engine.syncOnce();
    expect(report.error).toMatchObject({ kind: 'STORAGE', phase: 'pull', retryable: true });
  });

  it('drops a corrupt stored cursor and pulls from the start instead of failing forever', async () => {
    const { server, cursors, engine } = setup();
    server.feed = makeChanges(3);
    await cursors.set(SHOP, 'not a valid cursor!');
    const report = await engine.syncOnce();
    expect(report.error).toBeUndefined();
    expect(server.pullQueries[0]).not.toHaveProperty('cursor');
    expect(report.pulled).toBe(3);
    expect(await cursors.get(SHOP)).toBe('c3');
  });

  it('pull errors after a successful push keep the push results', async () => {
    const { server, engine, enqueueMany } = setup();
    await enqueueMany(2);
    server.pullErrors.push(new SyncHttpError({ status: 503, code: 'SERVICE_UNAVAILABLE' }));
    const report = await engine.syncOnce();
    expect(report).toMatchObject({ pushed: 2, pendingOps: 0, pages: 0 });
    expect(report.error).toMatchObject({
      kind: 'HTTP',
      phase: 'pull',
      status: 503,
      code: 'SERVICE_UNAVAILABLE',
      retryable: true
    });
  });
});

describe('errors and backoff', () => {
  it('backoffDelay is full jitter within [0, min(cap, base * 2^attempt))', () => {
    expect(backoffDelay(0, () => 0, 1000, 300_000)).toBe(0);
    expect(backoffDelay(0, () => 0.999, 1000, 300_000)).toBe(999);
    expect(backoffDelay(3, () => 0.5, 1000, 300_000)).toBe(4000);
    expect(backoffDelay(20, () => 0.999, 1000, 300_000)).toBe(299_700);
    expect(backoffDelay(10_000, () => 0.999, 1000, 300_000)).toBe(299_700);
    expect(backoffDelay(-5, () => 0.5, 1000, 300_000)).toBe(500);
    expect(backoffDelay(2, () => 7, 1000, 300_000)).toBe(4000); // bad random clamped
    expect(backoffDelay(2, () => -1, 1000, 300_000)).toBe(0);
  });

  it('grows the delay on consecutive failures, caps it, and resets after a clean round', async () => {
    const { server, engine } = setup({ random: () => 0.999, maxBackoffMs: 10_000 });
    const delays: number[] = [];
    for (let i = 0; i < 6; i += 1) {
      server.pullErrors.push(new TypeError('Failed to fetch'));
      delays.push((await engine.syncOnce()).retryInMs!);
    }
    expect(delays).toEqual([999, 1998, 3996, 7992, 9990, 9990]);
    expect((await engine.syncOnce()).retryInMs).toBeUndefined();
    server.pullErrors.push(new TypeError('Failed to fetch'));
    expect((await engine.syncOnce()).retryInMs).toBe(999);
  });

  it('defaults to a 5 minute cap', async () => {
    const { server, engine } = setup({ random: () => 0.999 });
    let last = 0;
    for (let i = 0; i < 15; i += 1) {
      server.pullErrors.push(new SyncHttpError({ status: 500 }));
      last = (await engine.syncOnce()).retryInMs!;
    }
    expect(last).toBe(Math.floor(0.999 * 300_000));
  });

  it('honours Retry-After on 429', async () => {
    const { server, engine, enqueueMany } = setup({ random: () => 0 });
    await enqueueMany(1);
    server.pushErrors.push(new SyncHttpError({ status: 429, code: 'RATE_LIMITED', retryAfterMs: 30_000 }));
    const report = await engine.syncOnce();
    expect(report.error).toMatchObject({ kind: 'HTTP', status: 429, retryable: true });
    expect(report.retryInMs).toBe(30_000);
    expect(report.authError).toBeUndefined();
  });

  it('uses the larger of backoff and Retry-After', async () => {
    const { server, engine } = setup({ random: () => 0.999, baseBackoffMs: 100_000 });
    server.pullErrors.push(new SyncHttpError({ status: 503, retryAfterMs: 5 }));
    expect((await engine.syncOnce()).retryInMs).toBe(99_900);
  });

  it.each<[number, ErrorCode | undefined]>([
    [401, 'TOKEN_EXPIRED'],
    [401, 'SESSION_REVOKED'],
    [401, undefined],
    [403, 'FORBIDDEN'],
    [403, 'DEVICE_MISMATCH'],
    [409, 'DEVICE_MISMATCH']
  ])('HTTP %i %s is a non-retryable auth error', async (status, code) => {
    const { server, store, engine, enqueueMany } = setup();
    await enqueueMany(2);
    server.pushErrors.push(new SyncHttpError({ status, code }));
    const report = await engine.syncOnce();
    expect(report.authError).toEqual({ status, code });
    expect(report.error).toMatchObject({ kind: 'HTTP', phase: 'push', retryable: false, status });
    expect(report.retryInMs).toBeUndefined();
    expect(report.pages).toBe(0);
    expect(await store.count()).toBe(2);
  });

  it.each([400, 404, 413])('HTTP %i is a non-retryable error that is not an auth error', async (status) => {
    const { server, engine } = setup();
    server.pullErrors.push(new SyncHttpError({ status, code: 'VALIDATION_FAILED' }));
    const report = await engine.syncOnce();
    expect(report.error).toMatchObject({ kind: 'HTTP', retryable: false, status, code: 'VALIDATION_FAILED' });
    expect(report.authError).toBeUndefined();
    expect(report.retryInMs).toBeUndefined();
  });

  it.each([408, 500, 502, 503])('HTTP %i is retryable', async (status) => {
    const { server, engine } = setup();
    server.pullErrors.push(new SyncHttpError({ status }));
    const report = await engine.syncOnce();
    expect(report.error).toMatchObject({ kind: 'HTTP', retryable: true, status });
    expect(report.error).not.toHaveProperty('code');
    expect(report.retryInMs).toBeDefined();
  });

  it('a malformed server response is retryable; a bad client request is not', async () => {
    const a = setup();
    a.server.pullErrors.push(new SyncProtocolError('response', 'bad'));
    expect((await a.engine.syncOnce()).error).toMatchObject({ kind: 'PROTOCOL', retryable: true });
    const b = setup();
    await b.enqueueMany(1);
    b.server.pushErrors.push(new SyncProtocolError('request', 'bad'));
    const report = await b.engine.syncOnce();
    expect(report.error).toMatchObject({ kind: 'CLIENT', phase: 'push', retryable: false });
    expect(report.retryInMs).toBeUndefined();
  });

  it('never puts tokens or payloads in the report', async () => {
    const { server, engine, enqueueMany } = setup();
    await enqueueMany(1, () => ({ name: 'Paracetamol 500' }));
    server.pushErrors.push(new Error('Bearer secret-token Paracetamol 500'));
    const report = await engine.syncOnce();
    expect(JSON.stringify(report)).not.toMatch(/secret-token|Paracetamol/);
  });
});

describe('re-entrancy', () => {
  it('concurrent syncOnce calls share one round', async () => {
    const { server, engine, enqueueMany } = setup();
    await enqueueMany(1);
    const a = engine.syncOnce();
    const b = engine.syncOnce();
    expect(b).toBe(a);
    await a;
    expect(server.pushBodies).toHaveLength(1);
    expect(server.pullQueries).toHaveLength(1);
    const c = engine.syncOnce();
    expect(c).not.toBe(a);
    await c;
    expect(server.pullQueries).toHaveLength(2);
  });

  it('a new round can start after a failed one', async () => {
    const { server, engine } = setup();
    server.pullErrors.push(new TypeError('offline'));
    const first = engine.syncOnce();
    await first;
    const second = engine.syncOnce();
    expect(second).not.toBe(first);
    expect((await second).error).toBeUndefined();
  });
});
