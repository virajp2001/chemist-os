import { beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

const { authMock } = vi.hoisted(() => ({ authMock: vi.fn() }));
vi.mock('@/auth', () => ({ auth: authMock }));

import { ApiError, parseBody, withAuth, type ApiContext } from '@/server/api';
import { BackendRequestError } from '@/server/backend';

const session = (role = 'CASHIER') => ({
  user: { id: 'user-1', role, name: 'Test' },
  backendToken: 'backend-jwt',
  expires: '2999-01-01'
});

const call = (handler: ReturnType<typeof withAuth<any>>, params: Record<string, string> = {}, init?: RequestInit) =>
  handler(new Request('http://app.test/api/x?q=dolo', init), { params: Promise.resolve(params) });

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('withAuth', () => {
  it('returns 401 when there is no session', async () => {
    authMock.mockResolvedValue(null);
    const handler = vi.fn();
    const res = await call(withAuth(handler));
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ success: false, message: 'Unauthorized', data: null });
    expect(handler).not.toHaveBeenCalled();
  });

  it('returns 401 when the session has no backend token', async () => {
    authMock.mockResolvedValue({ ...session(), backendToken: undefined });
    expect((await call(withAuth(async () => 'x'))).status).toBe(401);
  });

  it('returns 403 when the role lacks the required permission', async () => {
    authMock.mockResolvedValue(session('CASHIER'));
    const handler = vi.fn();
    const res = await call(withAuth(handler, { permission: 'stock.add' }));
    expect(res.status).toBe(403);
    expect(handler).not.toHaveBeenCalled();
  });

  it('passes token, user, params and search params to the handler and wraps the result', async () => {
    authMock.mockResolvedValue(session('PHARMACIST'));
    const handler = vi.fn(async (_ctx: ApiContext<{ id: string }>) => ({ id: 'm1' }));

    const res = await call(withAuth(handler, { message: 'Loaded', status: 201, permission: 'stock.add' }), {
      id: 'm1'
    });

    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({ success: true, message: 'Loaded', data: { id: 'm1' } });
    expect(handler).toHaveBeenCalledWith(
      expect.objectContaining({ token: 'backend-jwt', userId: 'user-1', role: 'PHARMACIST', params: { id: 'm1' } })
    );
    expect(handler.mock.calls[0]![0].searchParams.get('q')).toBe('dolo');
  });

  it('keeps the backend status and message for backend errors', async () => {
    authMock.mockResolvedValue(session());
    const res = await call(
      withAuth(async () => {
        throw new BackendRequestError('Customer not found', 404);
      })
    );
    expect(res.status).toBe(404);
    expect((await res.json()).message).toBe('Customer not found');
  });

  it('maps ApiError to its status', async () => {
    authMock.mockResolvedValue(session());
    const res = await call(
      withAuth(async () => {
        throw new ApiError(422, 'Nope');
      })
    );
    expect(res.status).toBe(422);
  });

  it('turns validation failures into 400 with the field name', async () => {
    authMock.mockResolvedValue(session());
    const schema = z.object({ openingCash: z.number().nonnegative() });
    const res = await call(
      withAuth(async ({ req }) => parseBody(req, schema)),
      {},
      { method: 'POST', body: JSON.stringify({ openingCash: -1 }) }
    );
    expect(res.status).toBe(400);
    expect((await res.json()).message).toMatch(/^openingCash: /);
  });

  it('returns 400 for malformed JSON', async () => {
    authMock.mockResolvedValue(session());
    const res = await call(
      withAuth(async ({ req }) => parseBody(req, z.object({}))),
      {},
      { method: 'POST', body: '{oops' }
    );
    expect(res.status).toBe(400);
    expect((await res.json()).message).toBe('Request body must be valid JSON');
  });

  it('hides unexpected errors behind a generic 500', async () => {
    authMock.mockResolvedValue(session());
    const res = await call(
      withAuth(async () => {
        throw new Error('db password is hunter2');
      })
    );
    expect(res.status).toBe(500);
    expect((await res.json()).message).toBe('Internal server error');
  });

  it('passes a returned Response through untouched', async () => {
    authMock.mockResolvedValue(session());
    const res = await call(withAuth(async () => new Response('raw', { status: 202 })));
    expect(res.status).toBe(202);
  });
});
