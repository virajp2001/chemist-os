import type { PaymentMode } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { logActivity } from '@/shared/audit';
import { conflict, notFound } from '@/shared/errors';
import type { EndShiftInput, StartShiftInput } from './shifts.schema';

export type SalesTotals = {
  cashSales: number;
  upiSales: number;
  cardSales: number;
  creditSales: number;
  totalSales: number;
  totalBills: number;
};

/** Sums sales by payment mode. Pure function, so it is easy to unit-test. */
export function sumByPaymentMode(sales: Array<{ paymentMode: PaymentMode; totalAmount: number }>): SalesTotals {
  const totals: SalesTotals = { cashSales: 0, upiSales: 0, cardSales: 0, creditSales: 0, totalSales: 0, totalBills: 0 };
  for (const sale of sales) {
    const amount = Number(sale.totalAmount);
    totals.totalBills += 1;
    totals.totalSales += amount;
    if (sale.paymentMode === 'UPI') totals.upiSales += amount;
    else if (sale.paymentMode === 'CARD') totals.cardSales += amount;
    else if (sale.paymentMode === 'CREDIT') totals.creditSales += amount;
    else totals.cashSales += amount;
  }
  return totals;
}

function findActiveShift(userId: string) {
  return prisma.shift.findFirst({ where: { userId, isActive: true }, orderBy: { startedAt: 'desc' } });
}

/** Active shift id for a user, used to tag new sales. */
export async function getActiveShiftId(userId: string): Promise<string | undefined> {
  return (await findActiveShift(userId))?.id;
}

async function salesTotalsSince(userId: string, since: Date) {
  const sales = await prisma.sale.findMany({
    where: { userId, isVoided: false, createdAt: { gte: since } },
    select: { paymentMode: true, totalAmount: true }
  });
  return sumByPaymentMode(sales);
}

export async function startShift(userId: string, input: StartShiftInput) {
  if (await findActiveShift(userId)) throw conflict('Shift already active');

  const shift = await prisma.shift.create({ data: { userId, openingCash: input.openingCash } });
  await logActivity({ userId, action: 'START', entity: 'SHIFT', entityId: shift.id });

  return { shiftId: shift.id, openingCash: shift.openingCash, startedAt: shift.startedAt };
}

/** Current shift with live sales totals, or null when no shift is open. */
export async function getCurrentShift(userId: string) {
  const shift = await findActiveShift(userId);
  if (!shift) return null;

  const totals = await salesTotalsSince(userId, shift.startedAt);
  return {
    shiftId: shift.id,
    openingCash: shift.openingCash,
    startedAt: shift.startedAt,
    cashSales: totals.cashSales,
    upiSales: totals.upiSales,
    cardSales: totals.cardSales,
    creditSales: totals.creditSales,
    totalBills: totals.totalBills
  };
}

/** Closes the drawer: expected cash = opening cash + cash sales. */
export async function endShift(userId: string, input: EndShiftInput) {
  const shift = await findActiveShift(userId);
  if (!shift) throw notFound('No active shift');

  const totals = await salesTotalsSince(userId, shift.startedAt);
  const expectedCash = shift.openingCash + totals.cashSales;
  const difference = input.actualCash - expectedCash;

  const closed = await prisma.shift.update({
    where: { id: shift.id },
    data: {
      isActive: false,
      endedAt: new Date(),
      closingCash: input.actualCash,
      expectedCash,
      difference,
      cashSales: totals.cashSales,
      upiSales: totals.upiSales,
      cardSales: totals.cardSales,
      creditSales: totals.creditSales,
      totalBills: totals.totalBills,
      notes: input.notes
    }
  });
  await logActivity({ userId, action: 'END', entity: 'SHIFT', entityId: shift.id });

  return {
    shiftId: closed.id,
    openingCash: closed.openingCash,
    expectedCash,
    actualCash: input.actualCash,
    difference,
    cashSales: totals.cashSales,
    upiSales: totals.upiSales,
    totalBills: totals.totalBills,
    endedAt: closed.endedAt
  };
}
