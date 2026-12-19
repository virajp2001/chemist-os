import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { UserRole } from '@prisma/client';
import { prismaMock } from '../helpers/prisma-mock';
import { authHeader, testApp } from '../helpers/app';

let app: FastifyInstance;

beforeAll(async () => {
  app = testApp();
  await app.ready();
});

afterAll(() => app.close());

// Role matrix for representative endpoints. Keep in sync with the routes' authorize() calls.
const matrix: Array<{ method: 'GET' | 'POST'; url: string; allowed: UserRole[] }> = [
  { method: 'GET', url: '/api/v1/users', allowed: ['ADMIN'] },
  { method: 'GET', url: '/api/v1/reports/profit-loss', allowed: ['ADMIN'] },
  { method: 'GET', url: '/api/v1/reports/stock', allowed: ['ADMIN', 'PHARMACIST'] },
  { method: 'GET', url: '/api/v1/suppliers', allowed: ['ADMIN', 'PHARMACIST'] },
  { method: 'GET', url: '/api/v1/medicines/low-stock', allowed: ['ADMIN', 'PHARMACIST'] },
  { method: 'GET', url: '/api/v1/medicines', allowed: ['ADMIN', 'PHARMACIST', 'CASHIER'] },
  { method: 'GET', url: '/api/v1/sales', allowed: ['ADMIN', 'PHARMACIST', 'CASHIER'] },
  { method: 'GET', url: '/api/v1/customers', allowed: ['ADMIN', 'PHARMACIST', 'CASHIER'] }
];

const roles: UserRole[] = ['ADMIN', 'PHARMACIST', 'CASHIER'];

describe('role-based access', () => {
  for (const { method, url, allowed } of matrix) {
    for (const role of roles) {
      const shouldAllow = allowed.includes(role);
      it(`${role} ${shouldAllow ? 'can' : 'cannot'} ${method} ${url}`, async () => {
        // Any list query returns empty data; aggregates return zeros.
        for (const model of ['user', 'supplier', 'medicine', 'sale', 'customer', 'batch']) {
          prismaMock[model].findMany.mockResolvedValue([]);
        }
        prismaMock.sale.aggregate.mockResolvedValue({ _sum: {} });
        prismaMock.batch.aggregate.mockResolvedValue({ _sum: {} });

        const res = await app.inject({ method, url, headers: authHeader(role) });
        if (shouldAllow) {
          expect(res.statusCode).toBe(200);
        } else {
          expect(res.statusCode).toBe(403);
          expect(res.json()).toEqual({ error: 'Forbidden' });
        }
      });
    }
  }
});
