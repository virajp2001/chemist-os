import { afterEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { type FastifyInstance } from 'fastify';
import { ErrorCode, errorResponseSchema, livenessResponseSchema, readinessResponseSchema } from '@chemist/contracts';
import { AppError, conflict, ruleViolation } from '../src/shared/errors.js';
import { validate } from '../src/shared/validation.js';
import { testApp } from './helpers.js';

let app: FastifyInstance;
afterEach(async () => {
  await app?.close();
});

describe('health', () => {
  it('reports liveness with the app version', async () => {
    app = await testApp();
    const res = await app.inject({ method: 'GET', url: '/health' });
    expect(res.statusCode).toBe(200);
    const body = livenessResponseSchema.parse(res.json());
    expect(body.version).toBe('1.2.3');
  });

  it('is ready when every dependency check passes', async () => {
    app = await testApp({}, { readinessChecks: { database: async () => 1 } });
    const res = await app.inject({ method: 'GET', url: '/health/ready' });
    expect(res.statusCode).toBe(200);
    expect(readinessResponseSchema.parse(res.json())).toEqual({ status: 'ready', checks: { database: 'up' } });
  });

  it('returns 503 without leaking the failure reason when a dependency is down', async () => {
    app = await testApp(
      {},
      {
        readinessChecks: {
          database: async () => {
            throw new Error('password authentication failed for user "secret"');
          }
        }
      }
    );
    const res = await app.inject({ method: 'GET', url: '/health/ready' });
    expect(res.statusCode).toBe(503);
    expect(res.json()).toEqual({ status: 'unavailable', checks: { database: 'down' } });
    expect(res.body).not.toContain('secret');
  });

  it('treats a hanging dependency as down', async () => {
    app = await testApp({}, { readinessChecks: { database: () => new Promise(() => {}) } });
    const res = await app.inject({ method: 'GET', url: '/health/ready' });
    expect(res.statusCode).toBe(503);
  }, 5_000);
});

describe('error responses', () => {
  const expectErrorShape = (raw: unknown) => errorResponseSchema.parse(raw);

  it('returns ROUTE_NOT_FOUND for unknown routes, without echoing the query string', async () => {
    app = await testApp();
    const res = await app.inject({ method: 'GET', url: '/nope?token=abc' });
    expect(res.statusCode).toBe(404);
    const body = expectErrorShape(res.json());
    expect(body.code).toBe(ErrorCode.ROUTE_NOT_FOUND);
    expect(body.error).not.toContain('token');
    expect(body.requestId).toBe(res.headers['x-request-id']);
  });

  it('maps AppError to its status and code', async () => {
    app = await testApp();
    app.get('/conflict', async () => {
      throw conflict('Shop already exists', { field: 'licenceNo' });
    });
    app.get('/rule', async () => {
      throw ruleViolation(ErrorCode.RX_REQUIRED, 'Prescription required');
    });
    const a = await app.inject({ method: 'GET', url: '/conflict' });
    expect(a.statusCode).toBe(409);
    expect(expectErrorShape(a.json())).toMatchObject({
      error: 'Shop already exists',
      code: 'CONFLICT',
      details: { field: 'licenceNo' }
    });
    const b = await app.inject({ method: 'GET', url: '/rule' });
    expect(b.statusCode).toBe(422);
    expect(b.json().code).toBe('RX_REQUIRED');
  });

  it('turns zod validation failures into VALIDATION_FAILED naming the field', async () => {
    app = await testApp();
    app.post('/items', async (req) => validate(z.object({ qty: z.number().int().positive() }), req.body));
    const res = await app.inject({ method: 'POST', url: '/items', payload: { qty: -1 } });
    expect(res.statusCode).toBe(400);
    const body = expectErrorShape(res.json());
    expect(body.code).toBe(ErrorCode.VALIDATION_FAILED);
    expect(body.error).toMatch(/^qty: /);
    expect(body.details).toBeDefined();
  });

  it('returns MALFORMED_REQUEST for invalid JSON', async () => {
    app = await testApp();
    app.post('/items', async () => ({ ok: true }));
    const res = await app.inject({
      method: 'POST',
      url: '/items',
      headers: { 'content-type': 'application/json' },
      payload: '{"qty":'
    });
    expect(res.statusCode).toBe(400);
    expect(expectErrorShape(res.json()).code).toBe(ErrorCode.MALFORMED_REQUEST);
  });

  it('hides internal error details behind INTERNAL_ERROR', async () => {
    app = await testApp();
    app.get('/boom', async () => {
      throw new Error('connection string postgres://user:pw@db');
    });
    app.get('/boom-app', async () => {
      throw new AppError(500, ErrorCode.INTERNAL_ERROR, 'Internal server error');
    });
    const res = await app.inject({ method: 'GET', url: '/boom' });
    expect(res.statusCode).toBe(500);
    expect(expectErrorShape(res.json())).toMatchObject({ error: 'Internal server error', code: 'INTERNAL_ERROR' });
    expect(res.body).not.toContain('postgres://');
    expect((await app.inject({ method: 'GET', url: '/boom-app' })).statusCode).toBe(500);
  });

  it('returns RATE_LIMITED after too many requests', async () => {
    app = await testApp({ RATE_LIMIT_MAX: '2' });
    app.get('/ping', async () => ({ ok: true }));
    await app.inject({ method: 'GET', url: '/ping' });
    await app.inject({ method: 'GET', url: '/ping' });
    const res = await app.inject({ method: 'GET', url: '/ping' });
    expect(res.statusCode).toBe(429);
    expect(expectErrorShape(res.json()).code).toBe(ErrorCode.RATE_LIMITED);
    // Health probes are exempt so load balancers never get throttled.
    expect((await app.inject({ method: 'GET', url: '/health' })).statusCode).toBe(200);
  });
});

describe('request IDs and security headers', () => {
  it('keeps a safe incoming request id and replaces an unsafe one', async () => {
    app = await testApp();
    const kept = await app.inject({ method: 'GET', url: '/health', headers: { 'x-request-id': 'abc-12345678' } });
    expect(kept.headers['x-request-id']).toBe('abc-12345678');
    const replaced = await app.inject({
      method: 'GET',
      url: '/health',
      headers: { 'x-request-id': 'bad id\nwith newline' }
    });
    expect(replaced.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('sends helmet security headers', async () => {
    app = await testApp();
    const res = await app.inject({ method: 'GET', url: '/health' });
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-powered-by']).toBeUndefined();
  });

  it('allows CORS only for configured origins', async () => {
    app = await testApp();
    const ok = await app.inject({ method: 'GET', url: '/health', headers: { origin: 'http://allowed.example' } });
    expect(ok.headers['access-control-allow-origin']).toBe('http://allowed.example');
    const blocked = await app.inject({ method: 'GET', url: '/health', headers: { origin: 'http://evil.example' } });
    expect(blocked.headers['access-control-allow-origin']).toBeUndefined();
  });
});
