import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { Prisma } from '@prisma/client';
import { prismaMock } from '../helpers/prisma-mock';
import { authHeader, testApp } from '../helpers/app';

let app: FastifyInstance;

beforeAll(async () => {
  app = testApp();
  await app.ready();
});

afterAll(() => app.close());

const prismaError = (code: string) =>
  new Prisma.PrismaClientKnownRequestError('db error', { code, clientVersion: 'test' });

describe('validation', () => {
  it('rejects an invalid customer with 400, a readable message and field details', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/customers',
      headers: authHeader('CASHIER'),
      payload: { name: 'A', creditLimit: -5 }
    });
    expect(res.statusCode).toBe(400);
    const body = res.json();
    expect(body.error).toMatch(/name/);
    expect(body.details.fieldErrors).toHaveProperty('creditLimit');
    expect(prismaMock.customer.create).not.toHaveBeenCalled();
  });

  it('rejects a sale with no items', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/sales',
      headers: authHeader('CASHIER'),
      payload: { soldById: 'u', items: [], payment: { method: 'CASH', amount: 0 } }
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().error).toContain('At least one item is required');
  });

  it('ignores unknown fields when updating a medicine (no mass assignment)', async () => {
    prismaMock.medicine.update.mockResolvedValue({ id: 'm1', name: 'New name' });
    const res = await app.inject({
      method: 'PUT',
      url: '/api/v1/medicines/m1',
      headers: authHeader('PHARMACIST'),
      payload: { name: 'New name', isActive: false, id: 'hijack' }
    });
    expect(res.statusCode).toBe(200);
    expect(prismaMock.medicine.update).toHaveBeenCalledWith({ where: { id: 'm1' }, data: { name: 'New name' } });
  });

  it('rejects malformed JSON with 400', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/customers',
      headers: { ...authHeader('CASHIER'), 'content-type': 'application/json' },
      payload: '{not json'
    });
    expect(res.statusCode).toBe(400);
  });
});

describe('error handler', () => {
  it('maps "record not found" (P2025) to 404', async () => {
    prismaMock.supplier.update.mockRejectedValue(prismaError('P2025'));
    const res = await app.inject({
      method: 'PUT',
      url: '/api/v1/suppliers/missing',
      headers: authHeader('PHARMACIST'),
      payload: { name: 'Acme Pharma' }
    });
    expect(res.statusCode).toBe(404);
    expect(res.json()).toEqual({ error: 'Record not found' });
  });

  it('maps unique-constraint violations (P2002) to 409', async () => {
    prismaMock.user.create.mockRejectedValue(prismaError('P2002'));
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/users',
      headers: authHeader('ADMIN'),
      payload: { username: 'taken', password: 'secret123', role: 'CASHIER' }
    });
    expect(res.statusCode).toBe(409);
  });

  it('hides internal error details behind a generic 500', async () => {
    prismaMock.sale.findMany.mockRejectedValue(new Error('connection string postgres://secret@db leaked'));
    const res = await app.inject({ method: 'GET', url: '/api/v1/sales', headers: authHeader('ADMIN') });
    expect(res.statusCode).toBe(500);
    expect(res.json()).toEqual({ error: 'Internal server error' });
  });

  it('returns JSON 404 for unknown routes', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/v1/does-not-exist', headers: authHeader() });
    expect(res.statusCode).toBe(404);
    expect(res.json().error).toContain('not found');
  });

  it('returns 404 for a missing sale', async () => {
    prismaMock.sale.findFirst.mockResolvedValue(null);
    const res = await app.inject({ method: 'GET', url: '/api/v1/sales/nope', headers: authHeader('CASHIER') });
    expect(res.statusCode).toBe(404);
    expect(res.json()).toEqual({ error: 'Sale not found' });
  });
});

describe('sensitive data', () => {
  it('user-activity report never selects password hashes', async () => {
    prismaMock.activityLog.findMany.mockResolvedValue([]);
    await app.inject({ method: 'GET', url: '/api/v1/reports/user-activity', headers: authHeader('ADMIN') });
    const include = prismaMock.activityLog.findMany.mock.calls[0][0].include;
    expect(include.user.select).not.toHaveProperty('password');
  });

  it('users list never selects password hashes', async () => {
    prismaMock.user.findMany.mockResolvedValue([]);
    await app.inject({ method: 'GET', url: '/api/v1/users', headers: authHeader('ADMIN') });
    expect(prismaMock.user.findMany.mock.calls[0][0].select).not.toHaveProperty('password');
  });
});
