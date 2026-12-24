import {
  ErrorCode,
  errorResponseSchema,
  syncPullQuerySchema,
  syncPullResponseSchema,
  syncPushBodySchema,
  syncPushResponseSchema,
  type SyncPullQuery,
  type SyncPullResponse,
  type SyncPushBody,
  type SyncPushResponse
} from '@chemist/contracts';

/** How the engine talks to the server. Implementations must throw `SyncHttpError` for HTTP failures. */
export interface SyncTransport {
  push(shopId: string, body: SyncPushBody): Promise<SyncPushResponse>;
  pull(shopId: string, query: SyncPullQuery): Promise<SyncPullResponse>;
}

/** The server answered with a non-2xx status. */
export class SyncHttpError extends Error {
  override readonly name = 'SyncHttpError';
  readonly status: number;
  readonly code: ErrorCode | undefined;
  readonly retryAfterMs: number | undefined;
  readonly requestId: string | undefined;
  constructor(init: {
    status: number;
    code?: ErrorCode | undefined;
    retryAfterMs?: number | undefined;
    requestId?: string | undefined;
  }) {
    super(`sync request failed with HTTP ${init.status}${init.code ? ` (${init.code})` : ''}`);
    this.status = init.status;
    this.code = init.code;
    this.retryAfterMs = init.retryAfterMs;
    this.requestId = init.requestId;
  }
}

/**
 * The request or response broke the contract: a 2xx body that is not JSON or does not match the schema
 * (`direction: 'response'`, worth retrying later), or a request the client should never have built
 * (`direction: 'request'`, a client bug; retrying will not help).
 */
export class SyncProtocolError extends Error {
  override readonly name = 'SyncProtocolError';
  constructor(
    readonly direction: 'request' | 'response',
    message: string
  ) {
    super(message);
  }
}

/** Minimal `fetch` shape the transport needs; the global `fetch` satisfies it. */
export interface FetchResponseLike {
  readonly ok: boolean;
  readonly status: number;
  readonly headers: { get(name: string): string | null };
  text(): Promise<string>;
}
export type FetchLike = (
  url: string,
  init: { method: string; headers: Record<string, string>; body?: string; signal?: AbortSignal }
) => Promise<FetchResponseLike>;

export interface FetchTransportOptions {
  /** API origin plus any prefix, e.g. `https://api.example.in/v1`. */
  baseUrl: string;
  /** Current access token, or null when logged out (the request is then not sent). */
  getAccessToken: () => string | null | Promise<string | null>;
  /**
   * Called once when the server says TOKEN_EXPIRED; return a fresh access token or null. The request is then retried
   * once (push is idempotent by opId, so this is safe). Without it, TOKEN_EXPIRED surfaces as a `SyncHttpError`.
   */
  refreshAccessToken?: () => Promise<string | null>;
  /** Defaults to the global `fetch`. */
  fetch?: FetchLike;
  /** Abort a request that takes longer than this. Default 30 s; a hung request would otherwise block every sync. */
  timeoutMs?: number;
  /** Clock for HTTP-date `Retry-After` values. Default `Date.now`. */
  now?: () => number;
}

/** Longest `Retry-After` the transport will pass on: 1 hour. Protects against absurd server values. */
export const MAX_RETRY_AFTER_MS = 60 * 60 * 1000;

/** Parse a `Retry-After` header (delay seconds or HTTP date) into milliseconds, capped at `MAX_RETRY_AFTER_MS`. */
export function parseRetryAfter(value: string | null, now: number = Date.now()): number | undefined {
  if (value === null) return undefined;
  const text = value.trim();
  let ms: number;
  if (/^\d+$/.test(text)) {
    ms = Number(text) * 1000;
  } else {
    const at = Date.parse(text);
    if (!Number.isFinite(at)) return undefined;
    ms = at - now;
  }
  if (!Number.isFinite(ms)) return undefined;
  return Math.min(Math.max(ms, 0), MAX_RETRY_AFTER_MS);
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}

function defaultFetch(): FetchLike {
  if (typeof globalThis.fetch !== 'function') {
    throw new TypeError('no global fetch available: pass options.fetch');
  }
  // Bound: browsers throw "Illegal invocation" when fetch is called with another `this`.
  return globalThis.fetch.bind(globalThis);
}

export function createFetchTransport(options: FetchTransportOptions): SyncTransport {
  const baseUrl = options.baseUrl.replace(/\/+$/, '');
  if (!/^https?:\/\//i.test(baseUrl)) throw new TypeError('baseUrl must be an http(s) URL');
  const doFetch = options.fetch ?? defaultFetch();
  const timeoutMs = options.timeoutMs ?? 30_000;
  const now = options.now ?? Date.now;

  function shopPath(shopId: string): string {
    if (shopId.length === 0) throw new SyncProtocolError('request', 'shopId is empty');
    return `${baseUrl}/shops/${encodeURIComponent(shopId)}/sync`;
  }

  async function send(method: 'GET' | 'POST', url: string, body: string | undefined): Promise<unknown> {
    let token = await options.getAccessToken();
    let refreshed = false;
    for (;;) {
      if (!token) throw new SyncHttpError({ status: 401, code: ErrorCode.UNAUTHENTICATED });
      const headers: Record<string, string> = { accept: 'application/json', authorization: `Bearer ${token}` };
      if (body !== undefined) headers['content-type'] = 'application/json';

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      let response: FetchResponseLike;
      let text: string;
      try {
        response = await doFetch(url, {
          method,
          headers,
          ...(body !== undefined ? { body } : {}),
          signal: controller.signal
        });
        text = await response.text();
      } finally {
        clearTimeout(timer);
      }

      if (response.ok) {
        const json = parseJson(text);
        if (json === undefined) throw new SyncProtocolError('response', 'server response is not JSON');
        return json;
      }

      const parsed = errorResponseSchema.safeParse(parseJson(text));
      const code = parsed.success ? parsed.data.code : undefined;
      if (response.status === 401 && code === ErrorCode.TOKEN_EXPIRED && options.refreshAccessToken && !refreshed) {
        refreshed = true;
        token = await options.refreshAccessToken();
        continue;
      }
      throw new SyncHttpError({
        status: response.status,
        code,
        retryAfterMs: parseRetryAfter(response.headers.get('retry-after'), now()),
        requestId: parsed.success ? parsed.data.requestId : undefined
      });
    }
  }

  return {
    async push(shopId, body) {
      const checked = syncPushBodySchema.safeParse(body);
      if (!checked.success) throw new SyncProtocolError('request', 'push body does not match the sync contract');
      const json = await send('POST', `${shopPath(shopId)}/push`, JSON.stringify(checked.data));
      const parsed = syncPushResponseSchema.safeParse(json);
      if (!parsed.success) throw new SyncProtocolError('response', 'push response does not match the sync contract');
      return parsed.data;
    },

    async pull(shopId, query) {
      const checked = syncPullQuerySchema.safeParse(query);
      if (!checked.success) throw new SyncProtocolError('request', 'pull query does not match the sync contract');
      const params = new URLSearchParams({ deviceId: checked.data.deviceId, limit: String(checked.data.limit) });
      if (checked.data.cursor !== undefined) params.set('cursor', checked.data.cursor);
      const json = await send('GET', `${shopPath(shopId)}/pull?${params.toString()}`, undefined);
      const parsed = syncPullResponseSchema.safeParse(json);
      if (!parsed.success) throw new SyncProtocolError('response', 'pull response does not match the sync contract');
      return parsed.data;
    }
  };
}
