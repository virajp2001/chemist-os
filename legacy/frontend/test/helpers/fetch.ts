import { vi } from 'vitest';

/** Stubs global fetch with a single JSON response and returns the mock for assertions. */
export function mockFetchJson(body: unknown, status = 200) {
  const fetchMock = vi.fn(
    async (_input: RequestInfo | URL, _init?: RequestInit) => new Response(JSON.stringify(body), { status })
  );
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}
