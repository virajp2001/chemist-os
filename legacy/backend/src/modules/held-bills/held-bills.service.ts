import type { Prisma } from '@prisma/client';
import { randomBytes } from 'crypto';
import { prisma } from '@/lib/prisma';
import { notFound } from '@/shared/errors';
import type { HoldBillInput } from './held-bills.schema';

function newHoldNumber() {
  return `HOLD-${Date.now()}-${randomBytes(3).toString('hex')}`;
}

function byHoldNumberOrId(value: string): Prisma.HeldBillWhereInput {
  return { OR: [{ holdNumber: value }, { id: value }] };
}

export async function listHeldBills() {
  const bills = await prisma.heldBill.findMany({ orderBy: { heldAt: 'desc' } });
  return bills.map((b) => ({
    holdNumber: b.holdNumber,
    items: b.items,
    customerId: b.customerId ?? undefined,
    subtotal: b.subtotal,
    discount: b.discount,
    note: b.note ?? undefined,
    heldAt: b.heldAt
  }));
}

export async function holdBill(input: HoldBillInput, userId: string) {
  const bill = await prisma.heldBill.create({
    data: {
      holdNumber: newHoldNumber(),
      items: input.items as Prisma.InputJsonValue,
      customerId: input.customerId,
      subtotal: input.subtotal,
      discount: input.discount,
      note: input.note,
      heldBy: userId
    }
  });
  return { holdNumber: bill.holdNumber };
}

export async function getHeldBill(holdNumber: string) {
  const bill = await prisma.heldBill.findFirst({ where: byHoldNumberOrId(holdNumber) });
  if (!bill) throw notFound('Held bill not found');
  return {
    items: bill.items,
    customerId: bill.customerId ?? undefined,
    subtotal: bill.subtotal,
    discount: bill.discount,
    note: bill.note ?? undefined
  };
}

export async function deleteHeldBill(holdNumber: string) {
  const result = await prisma.heldBill.deleteMany({ where: byHoldNumberOrId(holdNumber) });
  if (result.count === 0) throw notFound('Held bill not found');
  return { success: true };
}
