import { MovementType } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { logActivity } from '@/shared/audit';
import type { CreateReturnInput } from './returns.schema';

/** Puts returned quantities back into their batches and records RETURN movements. */
export async function createReturn(input: CreateReturnInput, actorId: string) {
  await prisma.$transaction(async (tx) => {
    for (const item of input.items) {
      await tx.batch.update({ where: { id: item.batchId }, data: { quantityLeft: { increment: item.quantity } } });
      await tx.stockMovement.create({
        data: {
          batchId: item.batchId,
          type: MovementType.RETURN,
          quantity: item.quantity,
          reason: input.reason ?? 'RETURN',
          saleId: input.saleId,
          userId: actorId
        }
      });
    }
  });

  await logActivity({ userId: actorId, action: 'CREATE', entity: 'RETURN', entityId: input.saleId });
  return { saleId: input.saleId, returned: input.items.length };
}
