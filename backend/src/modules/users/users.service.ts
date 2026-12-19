import { prisma } from '@/lib/prisma';
import { logActivity } from '@/shared/audit';
import { hashPassword } from '@/modules/auth/password';
import type { CreateUserInput, UpdateUserInput } from './users.schema';

const publicUserFields = { id: true, username: true, role: true, email: true, isActive: true } as const;

export function listUsers() {
  return prisma.user.findMany({
    orderBy: { createdAt: 'desc' },
    select: { ...publicUserFields, createdAt: true }
  });
}

export async function createUser(input: CreateUserInput, actorId?: string) {
  const created = await prisma.user.create({
    data: {
      username: input.username,
      email: input.email,
      role: input.role,
      password: await hashPassword(input.password)
    },
    select: publicUserFields
  });
  await logActivity({ userId: actorId, action: 'CREATE', entity: 'USER', entityId: created.id });
  return created;
}

export async function updateUser(id: string, input: UpdateUserInput, actorId?: string) {
  const updated = await prisma.user.update({ where: { id }, data: input, select: publicUserFields });
  await logActivity({ userId: actorId, action: 'UPDATE', entity: 'USER', entityId: id });
  return updated;
}
