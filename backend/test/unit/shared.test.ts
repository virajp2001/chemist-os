import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import jwt from 'jsonwebtoken';
import { canAccess } from '@/shared/authz';
import { AppError } from '@/shared/errors';
import { validate } from '@/shared/validation';
import { dateRange } from '@/shared/dates';
import { signAccessToken, verifyAccessToken } from '@/shared/jwt';

describe('canAccess (role hierarchy ADMIN > PHARMACIST > CASHIER)', () => {
  it.each([
    ['ADMIN', 'CASHIER', true],
    ['ADMIN', 'ADMIN', true],
    ['PHARMACIST', 'CASHIER', true],
    ['PHARMACIST', 'ADMIN', false],
    ['CASHIER', 'PHARMACIST', false],
    ['CASHIER', 'CASHIER', true]
  ] as const)('%s accessing %s route -> %s', (current, required, expected) => {
    expect(canAccess(current, required)).toBe(expected);
  });
});

describe('validate', () => {
  const schema = z.object({ name: z.string().min(2), qty: z.number().int() });

  it('returns parsed data when valid', () => {
    expect(validate(schema, { name: 'Dolo', qty: 2 })).toEqual({ name: 'Dolo', qty: 2 });
  });

  it('throws a 400 AppError with a readable message and field details', () => {
    try {
      validate(schema, { name: 'D', qty: 1.5 });
      expect.unreachable();
    } catch (err) {
      expect(err).toBeInstanceOf(AppError);
      const appErr = err as AppError;
      expect(appErr.statusCode).toBe(400);
      expect(appErr.message).toMatch(/^name: /);
      expect(appErr.details).toHaveProperty('fieldErrors.qty');
    }
  });
});

describe('dateRange', () => {
  it('is undefined when no bounds are given', () => {
    expect(dateRange()).toBeUndefined();
  });

  it('builds gte/lte filters', () => {
    const range = dateRange('2026-01-01', '2026-01-31');
    expect(range?.gte?.toISOString()).toBe('2026-01-01T00:00:00.000Z');
    expect(range?.lte?.toISOString()).toBe('2026-01-31T00:00:00.000Z');
  });
});

describe('JWT', () => {
  it('round-trips a valid token', () => {
    const token = signAccessToken({ sub: 'u1', role: 'PHARMACIST', username: 'p' });
    expect(verifyAccessToken(token)).toEqual({ sub: 'u1', role: 'PHARMACIST', username: 'p' });
  });

  it('rejects a token signed with another secret', () => {
    const forged = jwt.sign({ sub: 'u1', role: 'ADMIN', username: 'x' }, 'wrong-secret');
    expect(() => verifyAccessToken(forged)).toThrow();
  });

  it('rejects a token with an unknown role', () => {
    const token = jwt.sign({ sub: 'u1', role: 'SUPERUSER', username: 'x' }, 'test-secret');
    expect(() => verifyAccessToken(token)).toThrow('Invalid role');
  });
});
