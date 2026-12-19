import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { prismaMock } from '../helpers/prisma-mock';
import { authHeader, testApp } from '../helpers/app';
import { hashPassword } from '@/modules/auth/password';

let app: FastifyInstance;
let passwordHash: string;

beforeAll(async () => {
  app = testApp();
  await app.ready();
  passwordHash = await hashPassword('correct-password');
});

afterAll(() => app.close());

const activeUser = () => ({
  id: 'u1',
  username: 'pharma',
  email: 'p@example.com',
  role: 'PHARMACIST',
  isActive: true,
  password: passwordHash
});

describe('POST /api/v1/auth/login', () => {
  it('returns a token for valid credentials', async () => {
    prismaMock.user.findUnique.mockResolvedValue(activeUser());

    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { username: 'pharma', password: 'correct-password' }
    });

    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body).toMatchObject({ id: 'u1', role: 'PHARMACIST' });
    expect(body.accessToken).toEqual(expect.any(String));
    expect(body).not.toHaveProperty('password');
  });

  it('accepts email in place of username', async () => {
    prismaMock.user.findUnique.mockResolvedValue(null);
    prismaMock.user.findFirst.mockResolvedValue(activeUser());

    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { username: 'p@example.com', password: 'correct-password' }
    });
    expect(res.statusCode).toBe(200);
  });

  it('rejects a wrong password with 401', async () => {
    prismaMock.user.findUnique.mockResolvedValue(activeUser());
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { username: 'pharma', password: 'wrong-password' }
    });
    expect(res.statusCode).toBe(401);
    expect(res.json()).toEqual({ error: 'Unauthorized' });
  });

  it('rejects a deactivated user', async () => {
    prismaMock.user.findUnique.mockResolvedValue({ ...activeUser(), isActive: false });
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { username: 'pharma', password: 'correct-password' }
    });
    expect(res.statusCode).toBe(401);
  });

  it('rejects logging in with a role the user does not have', async () => {
    prismaMock.user.findUnique.mockResolvedValue(activeUser());
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { username: 'pharma', password: 'correct-password', role: 'admin' }
    });
    expect(res.statusCode).toBe(401);
    expect(res.json().error).toBe('Unauthorized role');
  });

  it('returns 400 with a string error for an invalid body', async () => {
    const res = await app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: { username: 'x' } });
    expect(res.statusCode).toBe(400);
    expect(typeof res.json().error).toBe('string');
  });
});

describe('authentication guard', () => {
  it('rejects requests without a bearer token', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/v1/sales' });
    expect(res.statusCode).toBe(401);
    expect(res.json()).toEqual({ error: 'Missing bearer token' });
  });

  it('rejects an invalid token', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/api/v1/sales',
      headers: { authorization: 'Bearer not-a-real-token' }
    });
    expect(res.statusCode).toBe(401);
    expect(res.json()).toEqual({ error: 'Invalid or expired token' });
  });

  it('leaves /health public', async () => {
    const res = await app.inject({ method: 'GET', url: '/health' });
    expect(res.statusCode).toBe(200);
    expect(res.json().status).toBe('ok');
  });

  it('GET /auth/me returns the current user', async () => {
    prismaMock.user.findUnique.mockResolvedValue({
      id: 'user-admin',
      username: 'admin',
      role: 'ADMIN',
      isActive: true
    });
    const res = await app.inject({ method: 'GET', url: '/api/v1/auth/me', headers: authHeader('ADMIN') });
    expect(res.statusCode).toBe(200);
    expect(res.json().username).toBe('admin');
  });
});
