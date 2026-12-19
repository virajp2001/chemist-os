import 'server-only';
import { serverEnv } from './env';

/** Error returned by the Fastify backend; keeps the backend's HTTP status. */
export class BackendRequestError extends Error {
  constructor(
    message: string,
    public readonly status: number
  ) {
    super(message);
    this.name = 'BackendRequestError';
  }
}

type BackendRequest = {
  path: string;
  token: string;
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  query?: Record<string, string | number | undefined | null>;
};

/** Typed HTTP client for the backend API (`/api/v1/...`). Server-side only. */
export async function backendRequest<T>({ path, token, method = 'GET', body, query }: BackendRequest): Promise<T> {
  const url = new URL(path, serverEnv.BACKEND_URL);
  for (const [key, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null && value !== '') url.searchParams.set(key, String(value));
  }

  const res = await fetch(url, {
    method,
    headers: {
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      Authorization: `Bearer ${token}`
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
    cache: 'no-store'
  });

  if (!res.ok) {
    let message = `Backend request failed: ${res.status}`;
    try {
      const json = (await res.json()) as { error?: unknown; message?: unknown };
      if (typeof json.error === 'string') message = json.error;
      else if (typeof json.message === 'string') message = json.message;
    } catch {
      // Non-JSON error body: keep the generic message.
    }
    throw new BackendRequestError(message, res.status);
  }

  return (await res.json()) as T;
}
