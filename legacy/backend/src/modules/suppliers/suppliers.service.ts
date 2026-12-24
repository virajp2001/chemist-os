import { prisma } from '@/lib/prisma';
import { logActivity } from '@/shared/audit';
import type { SupplierInput } from './suppliers.schema';

export function listSuppliers() {
  return prisma.supplier.findMany({ orderBy: { createdAt: 'desc' } });
}

export async function createSupplier(input: SupplierInput, actorId?: string) {
  const created = await prisma.supplier.create({ data: input });
  await logActivity({ userId: actorId, action: 'CREATE', entity: 'SUPPLIER', entityId: created.id });
  return created;
}

export async function updateSupplier(id: string, input: SupplierInput, actorId?: string) {
  const updated = await prisma.supplier.update({ where: { id }, data: input });
  await logActivity({ userId: actorId, action: 'UPDATE', entity: 'SUPPLIER', entityId: id });
  return updated;
}
