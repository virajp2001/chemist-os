import { MovementType } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { logActivity } from '@/shared/audit';
import type { StockInInput } from './purchases.schema';

export function listPurchases() {
  return prisma.batch.findMany({ include: { medicine: true, supplier: true }, orderBy: { createdAt: 'desc' } });
}

/** Receiving stock creates a new batch plus an IN stock movement, atomically. */
export async function receiveStock(input: StockInInput, actorId: string) {
  const created = await prisma.$transaction(async (tx) => {
    const batch = await tx.batch.create({
      data: {
        ...input,
        expiryDate: new Date(input.expiryDate),
        quantityLeft: input.quantityIn
      }
    });
    await tx.stockMovement.create({
      data: {
        batchId: batch.id,
        type: MovementType.IN,
        quantity: input.quantityIn,
        reason: 'PURCHASE',
        userId: actorId
      }
    });
    return batch;
  });

  await logActivity({ userId: actorId, action: 'CREATE', entity: 'BATCH', entityId: created.id });
  return created;
}

export function getPurchase(id: string) {
  return prisma.batch.findUnique({ where: { id } });
}
