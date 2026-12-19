import type { FastifyRequest, preHandlerAsyncHookHandler } from 'fastify';
import type { UserRole } from '@prisma/client';
import { forbidden, unauthorized } from './errors';

const roleOrder: Record<UserRole, number> = {
  ADMIN: 3,
  PHARMACIST: 2,
  CASHIER: 1
};

export function canAccess(current: UserRole, required: UserRole): boolean {
  return roleOrder[current] >= roleOrder[required];
}

/**
 * Route-level guard: `{ preHandler: authorize('PHARMACIST') }`.
 * Roles are hierarchical: ADMIN > PHARMACIST > CASHIER.
 */
export function authorize(required: UserRole): preHandlerAsyncHookHandler {
  return async (req) => {
    if (!req.authUser) throw unauthorized();
    if (!canAccess(req.authUser.role, required)) throw forbidden();
  };
}

export function getActorId(req: FastifyRequest): string | undefined {
  return req.authUser?.sub;
}
