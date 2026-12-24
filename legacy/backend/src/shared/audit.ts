import { prisma } from '@/lib/prisma';

export async function logActivity(params: {
  userId?: string;
  action: string;
  entity: string;
  entityId?: string;
  meta?: unknown;
}) {
  if (!params.userId) return;
  try {
    await prisma.activityLog.create({
      data: {
        userId: params.userId,
        action: params.action,
        entity: params.entity,
        entityId: params.entityId,
        meta: (params.meta as object | undefined) ?? undefined
      }
    });
  } catch {
    // Audit failures should not break business actions.
  }
}
