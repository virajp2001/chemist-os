/**
 * Browser-side client for this app's own /api routes.
 * Unwraps the { success, message, data } envelope and throws ApiClientError on failure,
 * so React Query hooks receive plain data and a readable error message.
 */
export class ApiClientError extends Error {
  constructor(
    message: string,
    public readonly status: number
  ) {
    super(message);
    this.name = 'ApiClientError';
  }
}

type Envelope<T> = { success: boolean; message: string; data: T };

type Query = Record<string, string | number | boolean | undefined | null>;

function withQuery(url: string, query?: Query): string {
  if (!query) return url;
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined && value !== null && value !== '') params.set(key, String(value));
  }
  const qs = params.toString();
  return qs ? `${url}${url.includes('?') ? '&' : '?'}${qs}` : url;
}

async function request<T>(method: string, url: string, body?: unknown, query?: Query): Promise<T> {
  const isForm = typeof FormData !== 'undefined' && body instanceof FormData;

  const res = await fetch(withQuery(url, query), {
    method,
    cache: 'no-store',
    headers: body !== undefined && !isForm ? { 'Content-Type': 'application/json' } : undefined,
    body: body === undefined ? undefined : isForm ? (body as FormData) : JSON.stringify(body)
  });

  let json: Envelope<T> | null = null;
  try {
    json = (await res.json()) as Envelope<T>;
  } catch {
    // Non-JSON response (e.g. proxy error page).
  }

  if (!res.ok || !json?.success) {
    throw new ApiClientError(json?.message || `Request failed (${res.status})`, res.status);
  }
  return json.data;
}

export const api = {
  get: <T>(url: string, query?: Query) => request<T>('GET', url, undefined, query),
  post: <T>(url: string, body?: unknown) => request<T>('POST', url, body ?? {}),
  put: <T>(url: string, body?: unknown) => request<T>('PUT', url, body ?? {}),
  patch: <T>(url: string, body?: unknown) => request<T>('PATCH', url, body ?? {}),
  delete: <T>(url: string) => request<T>('DELETE', url)
};

/**
 * Low-level variant taking a full RequestInit (body already serialised).
 * Prefer `api.get/post/...` in new code.
 */
export async function apiFetch<T>(url: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(url, {
    cache: 'no-store',
    ...init,
    headers: { 'Content-Type': 'application/json', ...(init.headers ?? {}) }
  });
  let json: Envelope<T> | null = null;
  try {
    json = (await res.json()) as Envelope<T>;
  } catch {
    // Non-JSON response.
  }
  if (!res.ok || !json?.success) {
    throw new ApiClientError(json?.message || `Request failed (${res.status})`, res.status);
  }
  return json.data;
}
