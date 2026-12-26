import type { SyncPushBody } from '@chemist/contracts';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  MAX_RETRY_AFTER_MS,
  SyncHttpError,
  SyncProtocolError,
  createFetchTransport,
  parseRetryAfter,
  type FetchLike,
  type FetchResponseLike
} from '../src/index.js';

const SHOP = '0190a1b2-0000-7000-8000-00000000aaaa';
const DEVICE = '0190a1b2-0000-7000-8000-00000000bbbb';
const OP_ID = '0190a1b2-0000-7000-8000-00000000cccc';
const HLC = `1767225600000-0000-${DEVICE}`;
const TOKEN = 'secret-access-token';

interface Call {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: string | undefined;
  signal: AbortSignal | undefined;
}

function reply(status: number, body: unknown, headers: Record<string, string> = {}): FetchResponseLike {
  const lower = Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v]));
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: (name) => lower[name.toLowerCase()] ?? null },
    text: async () => (typeof body === 'string' ? body : JSON.stringify(body))
  };
}

function fakeFetch(...responses: FetchResponseLike[]): { fetch: FetchLike; calls: Call[] } {
  const calls: Call[] = [];
  const fetch: FetchLike = async (url, init) => {
    calls.push({ url, method: init.method, headers: init.headers, body: init.body, signal: init.signal });
    const next = responses.shift();
    if (!next) throw new Error('no more fake responses');
    return next;
  };
  return { fetch, calls };
}

const body: SyncPushBody = {
  deviceId: DEVICE,
  appVersion: '1.0.0',
  ops: [{ opId: OP_ID, type: 'shop.updateProfile', hlc: HLC, payload: { name: 'Sharma Medical' } }]
};
const pushOk = { results: [{ opId: OP_ID, status: 'APPLIED' }], serverTime: '2026-12-24T10:00:00.000Z' };
const pullOk = { changes: [], cursor: 'abc_-9', hasMore: false, serverTime: '2026-12-24T10:00:00.000Z' };

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('createFetchTransport', () => {
  it('validates the base URL', () => {
    expect(() =>
      createFetchTransport({ baseUrl: 'ftp://x', getAccessToken: () => TOKEN, fetch: fakeFetch().fetch })
    ).toThrow(TypeError);
  });

  it('pushes JSON with the bearer token to the shop push URL', async () => {
    const { fetch, calls } = fakeFetch(reply(200, pushOk));
    const transport = createFetchTransport({
      baseUrl: 'https://api.test/v1/',
      getAccessToken: async () => TOKEN,
      fetch
    });
    await expect(transport.push(SHOP, body)).resolves.toEqual(pushOk);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe(`https://api.test/v1/shops/${SHOP}/sync/push`);
    expect(calls[0]!.method).toBe('POST');
    expect(calls[0]!.headers.authorization).toBe(`Bearer ${TOKEN}`);
    expect(calls[0]!.headers['content-type']).toBe('application/json');
    expect(JSON.parse(calls[0]!.body!)).toEqual(body);
    expect(calls[0]!.signal).toBeDefined();
  });

  it('pulls with safely encoded query parameters', async () => {
    const { fetch, calls } = fakeFetch(reply(200, pullOk), reply(200, pullOk));
    const transport = createFetchTransport({ baseUrl: 'https://api.test', getAccessToken: () => TOKEN, fetch });
    await transport.pull('shop/../x?y', { deviceId: DEVICE, limit: 50 });
    expect(calls[0]!.url).toBe(`https://api.test/shops/shop%2F..%2Fx%3Fy/sync/pull?deviceId=${DEVICE}&limit=50`);
    expect(calls[0]!.method).toBe('GET');
    expect(calls[0]!.body).toBeUndefined();
    expect(calls[0]!.headers['content-type']).toBeUndefined();
    await transport.pull(SHOP, { deviceId: DEVICE, limit: 200, cursor: 'c-1_2' });
    const url = new URL(calls[1]!.url);
    expect(url.searchParams.get('cursor')).toBe('c-1_2');
    expect(url.searchParams.get('limit')).toBe('200');
  });

  it('refuses invalid requests before sending them', async () => {
    const { fetch, calls } = fakeFetch();
    const transport = createFetchTransport({ baseUrl: 'https://api.test', getAccessToken: () => TOKEN, fetch });
    await expect(transport.push(SHOP, { ...body, ops: [] })).rejects.toMatchObject({ direction: 'request' });
    await expect(transport.pull(SHOP, { deviceId: DEVICE, limit: 50, cursor: 'a&b=c' })).rejects.toBeInstanceOf(
      SyncProtocolError
    );
    await expect(transport.pull('', { deviceId: DEVICE, limit: 50 })).rejects.toMatchObject({ direction: 'request' });
    expect(calls).toHaveLength(0);
  });

  it.each([
    ['non-JSON', 'not json'],
    ['wrong shape', { results: 'nope' }],
    ['bad result status', { results: [{ opId: OP_ID, status: 'MAYBE' }], serverTime: 'x' }]
  ])('rejects a malformed push response (%s)', async (_name, payload) => {
    const transport = createFetchTransport({
      baseUrl: 'https://api.test',
      getAccessToken: () => TOKEN,
      fetch: fakeFetch(reply(200, payload)).fetch
    });
    await expect(transport.push(SHOP, body)).rejects.toMatchObject({
      name: 'SyncProtocolError',
      direction: 'response'
    });
  });

  it.each([
    ['wrong shape', { changes: [{ entity: 'unknown' }], cursor: 'a', hasMore: false, serverTime: 'x' }],
    [
      'malformed entity name',
      { ...pullOk, changes: [{ entity: 'Stock Batch!', id: 'x', version: '1', op: 'UPSERT', data: {} }] }
    ],
    ['unsendable cursor', { ...pullOk, cursor: 'has space' }],
    ['overlong cursor', { ...pullOk, cursor: 'a'.repeat(65) }]
  ])('rejects a malformed pull response (%s)', async (_name, payload) => {
    const transport = createFetchTransport({
      baseUrl: 'https://api.test',
      getAccessToken: () => TOKEN,
      fetch: fakeFetch(reply(200, payload)).fetch
    });
    await expect(transport.pull(SHOP, { deviceId: DEVICE, limit: 10 })).rejects.toMatchObject({
      direction: 'response'
    });
  });

  it('passes changes for entities this app version does not know through unchanged (newer server)', async () => {
    const page = {
      ...pullOk,
      changes: [
        { entity: 'stock_batch', id: 'b1', version: '7', op: 'UPSERT', data: { qty: 10 } },
        { entity: 'shop', id: SHOP, version: '8', op: 'UPSERT', data: { name: 'Sharma Medical' } },
        { entity: 'khata_entry', id: 'k1', version: '9', op: 'DELETE', data: null }
      ]
    };
    const transport = createFetchTransport({
      baseUrl: 'https://api.test',
      getAccessToken: () => TOKEN,
      fetch: fakeFetch(reply(200, page)).fetch
    });
    await expect(transport.pull(SHOP, { deviceId: DEVICE, limit: 10 })).resolves.toEqual(page);
  });

  it('rejects an empty response cursor (syncCursorSchema needs at least 1 character)', async () => {
    const transport = createFetchTransport({
      baseUrl: 'https://api.test',
      getAccessToken: () => TOKEN,
      fetch: fakeFetch(reply(200, { ...pullOk, cursor: '' })).fetch
    });
    await expect(transport.pull(SHOP, { deviceId: DEVICE, limit: 10 })).rejects.toMatchObject({
      direction: 'response'
    });
  });

  it('maps HTTP errors to SyncHttpError without leaking the token or payload', async () => {
    const transport = createFetchTransport({
      baseUrl: 'https://api.test',
      getAccessToken: () => TOKEN,
      fetch: fakeFetch(
        reply(503, { error: 'down', code: 'SERVICE_UNAVAILABLE', requestId: 'r-1' }),
        reply(500, '<html>oops</html>')
      ).fetch
    });
    const first = await transport.push(SHOP, body).catch((e: unknown) => e);
    expect(first).toBeInstanceOf(SyncHttpError);
    expect(first).toMatchObject({
      status: 503,
      code: 'SERVICE_UNAVAILABLE',
      requestId: 'r-1',
      retryAfterMs: undefined
    });
    const text = `${(first as Error).message} ${JSON.stringify(first)}`;
    expect(text).not.toContain(TOKEN);
    expect(text).not.toContain('Sharma');
    const second = await transport.push(SHOP, body).catch((e: unknown) => e);
    expect(second).toMatchObject({ status: 500, code: undefined });
  });

  it('passes Retry-After on 429', async () => {
    const transport = createFetchTransport({
      baseUrl: 'https://api.test',
      getAccessToken: () => TOKEN,
      fetch: fakeFetch(reply(429, { error: 'slow down', code: 'RATE_LIMITED' }, { 'Retry-After': '7' })).fetch
    });
    await expect(transport.push(SHOP, body)).rejects.toMatchObject({
      status: 429,
      code: 'RATE_LIMITED',
      retryAfterMs: 7000
    });
  });

  it('does not send a request when logged out', async () => {
    const { fetch, calls } = fakeFetch();
    const transport = createFetchTransport({ baseUrl: 'https://api.test', getAccessToken: () => null, fetch });
    await expect(transport.push(SHOP, body)).rejects.toMatchObject({ status: 401, code: 'UNAUTHENTICATED' });
    expect(calls).toHaveLength(0);
  });

  it('refreshes once on TOKEN_EXPIRED and retries with the new token', async () => {
    const { fetch, calls } = fakeFetch(reply(401, { error: 'expired', code: 'TOKEN_EXPIRED' }), reply(200, pushOk));
    const refresh = vi.fn(async () => 'fresh-token');
    const transport = createFetchTransport({
      baseUrl: 'https://api.test',
      getAccessToken: () => TOKEN,
      refreshAccessToken: refresh,
      fetch
    });
    await expect(transport.push(SHOP, body)).resolves.toEqual(pushOk);
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(calls[1]!.headers.authorization).toBe('Bearer fresh-token');
    expect(calls[1]!.body).toBe(calls[0]!.body);
  });

  it('gives up after one refresh, and when refresh returns null', async () => {
    const expired = () => reply(401, { error: 'expired', code: 'TOKEN_EXPIRED' });
    const twice = fakeFetch(expired(), expired());
    const t1 = createFetchTransport({
      baseUrl: 'https://api.test',
      getAccessToken: () => TOKEN,
      refreshAccessToken: async () => 'fresh',
      fetch: twice.fetch
    });
    await expect(t1.push(SHOP, body)).rejects.toMatchObject({ status: 401, code: 'TOKEN_EXPIRED' });
    expect(twice.calls).toHaveLength(2);

    const once = fakeFetch(expired());
    const t2 = createFetchTransport({
      baseUrl: 'https://api.test',
      getAccessToken: () => TOKEN,
      refreshAccessToken: async () => null,
      fetch: once.fetch
    });
    await expect(t2.push(SHOP, body)).rejects.toMatchObject({ status: 401, code: 'UNAUTHENTICATED' });
    expect(once.calls).toHaveLength(1);
  });

  it('does not refresh on other 401 codes', async () => {
    const refresh = vi.fn(async () => 'fresh');
    const transport = createFetchTransport({
      baseUrl: 'https://api.test',
      getAccessToken: () => TOKEN,
      refreshAccessToken: refresh,
      fetch: fakeFetch(reply(401, { error: 'revoked', code: 'SESSION_REVOKED' })).fetch
    });
    await expect(transport.push(SHOP, body)).rejects.toMatchObject({ code: 'SESSION_REVOKED' });
    expect(refresh).not.toHaveBeenCalled();
  });

  it('aborts a request that hangs past the timeout', async () => {
    vi.useFakeTimers();
    const fetch: FetchLike = (_url, init) =>
      new Promise((_resolve, reject) => {
        init.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
      });
    const transport = createFetchTransport({
      baseUrl: 'https://api.test',
      getAccessToken: () => TOKEN,
      fetch,
      timeoutMs: 5000
    });
    const pending = transport.push(SHOP, body).catch((e: unknown) => e);
    await vi.advanceTimersByTimeAsync(5000);
    const error = await pending;
    expect(error).toMatchObject({ name: 'AbortError' });
  });

  it('uses the global fetch, bound to globalThis, by default', async () => {
    const calls: unknown[] = [];
    vi.stubGlobal('fetch', function (this: unknown, url: string) {
      calls.push(this);
      calls.push(url);
      return Promise.resolve(reply(200, pullOk));
    });
    const transport = createFetchTransport({ baseUrl: 'https://api.test', getAccessToken: () => TOKEN });
    await transport.pull(SHOP, { deviceId: DEVICE, limit: 1 });
    expect(calls[0]).toBe(globalThis);
  });

  it('explains when there is no fetch at all', () => {
    vi.stubGlobal('fetch', undefined);
    expect(() => createFetchTransport({ baseUrl: 'https://api.test', getAccessToken: () => TOKEN })).toThrow(/fetch/);
  });
});

describe('parseRetryAfter', () => {
  const now = Date.parse('2026-12-24T10:00:00Z');
  it.each([
    [null, undefined],
    ['0', 0],
    ['12', 12_000],
    [' 3 ', 3000],
    ['Thu, 24 Dec 2026 10:00:30 GMT', 30_000],
    ['Thu, 24 Dec 2026 09:59:00 GMT', 0],
    ['soon', undefined],
    ['999999999', MAX_RETRY_AFTER_MS]
  ])('parses %j as %j', (value, expected) => {
    expect(parseRetryAfter(value, now)).toBe(expected);
  });

  it('uses the current time by default', () => {
    expect(parseRetryAfter('1')).toBe(1000);
  });
});
