import { vi } from 'vitest';
import { describe, expect, it } from 'vitest';
import { api, apiFetch, ApiClientError } from '@/lib/api-client';
import { mockFetchJson } from '../helpers/fetch';

describe('api client', () => {
  it('unwraps the data field of a successful envelope', async () => {
    mockFetchJson({ success: true, message: 'ok', data: [{ id: 1 }] });
    await expect(api.get('/api/things')).resolves.toEqual([{ id: 1 }]);
  });

  it('builds query strings and skips empty values', async () => {
    const fetchMock = mockFetchJson({ success: true, message: 'ok', data: null });
    await api.get('/api/sales/list', { search: 'abc', page: 2, empty: '', missing: undefined });
    expect(fetchMock.mock.calls[0]![0]).toBe('/api/sales/list?search=abc&page=2');
  });

  it('sends JSON bodies with the right header', async () => {
    const fetchMock = mockFetchJson({ success: true, message: 'ok', data: {} });
    await api.post('/api/shift/start', { openingCash: 500 });
    const init = fetchMock.mock.calls[0]![1]!;
    expect(init.method).toBe('POST');
    expect(init.body).toBe('{"openingCash":500}');
    expect(init.headers).toEqual({ 'Content-Type': 'application/json' });
  });

  it('throws ApiClientError with the server message and status', async () => {
    mockFetchJson({ success: false, message: 'Shift already active', data: null }, 409);
    const error = await api.post('/api/shift/start', {}).catch((e) => e);
    expect(error).toBeInstanceOf(ApiClientError);
    expect(error).toMatchObject({ message: 'Shift already active', status: 409 });
  });

  it('throws a readable error for non-JSON responses', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('<html>Bad gateway</html>', { status: 502 }))
    );
    await expect(api.get('/api/x')).rejects.toMatchObject({ message: 'Request failed (502)', status: 502 });
  });

  it('apiFetch accepts a pre-serialised RequestInit', async () => {
    mockFetchJson({ success: true, message: 'ok', data: 7 });
    await expect(apiFetch<number>('/api/x', { method: 'POST', body: '{}' })).resolves.toBe(7);
  });
});
