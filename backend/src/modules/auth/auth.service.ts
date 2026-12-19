import type { UserRole } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { logActivity } from '@/shared/audit';
import { signAccessToken } from '@/shared/jwt';
import { unauthorized } from '@/shared/errors';
import { comparePassword } from './password';
import type { LoginInput } from './auth.schema';

export async function login(input: LoginInput) {
  // Allow login with either username or email.
  const user =
    (await prisma.user.findUnique({ where: { username: input.username } })) ??
    (await prisma.user.findFirst({ where: { email: input.username } }));

  if (!user || !user.isActive) throw unauthorized();

  const passwordOk = await comparePassword(input.password, user.password);
  if (!passwordOk) throw unauthorized();

  const requestedRole = input.role?.toUpperCase() as UserRole | undefined;
  if (requestedRole && user.role !== requestedRole) throw unauthorized('Unauthorized role');

  const accessToken = signAccessToken({ sub: user.id, role: user.role, username: user.username });

  await logActivity({ userId: user.id, action: 'LOGIN', entity: 'AUTH', entityId: user.id });

  return {
    id: user.id,
    username: user.username,
    email: user.email,
    role: user.role,
    accessToken
  };
}

export async function getCurrentUser(userId: string) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, username: true, email: true, role: true, isActive: true }
  });
  if (!user || !user.isActive) throw unauthorized();
  return user;
}
