import type { UserRole } from '@prisma/client';
import { buildApp } from '@/app';
import { signAccessToken } from '@/shared/jwt';

export function testApp() {
  return buildApp();
}

/** Authorization header for a user with the given role. */
export function authHeader(role: UserRole = 'ADMIN', sub = `user-${role.toLowerCase()}`) {
  return { authorization: `Bearer ${signAccessToken({ sub, role, username: role.toLowerCase() })}` };
}
