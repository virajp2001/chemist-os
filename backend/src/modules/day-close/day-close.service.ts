import { startOfDay, endOfDay } from 'date-fns';
import { prisma } from '@/lib/prisma';
import { logActivity } from '@/shared/audit';
import { conflict } from '@/shared/errors';
import { sumByPaymentMode } from '@/modules/shifts/shifts.service';

export async function getStatus(date = new Date()) {
  const day = startOfDay(date);
  const [closed, totalShifts] = await Promise.all([
    prisma.dayClose.findUnique({ where: { date: day } }),
    prisma.shift.count({ where: { startedAt: { gte: day, lte: endOfDay(date) } } })
  ]);
  return { isClosed: Boolean(closed), lastClosedAt: closed?.createdAt ?? null, totalShifts };
}

/** Aggregates today's real sales, returns and shifts into one DayClose record. */
export async function closeDay(userId: string, date = new Date()) {
  const day = startOfDay(date);
  const range = { gte: day, lte: endOfDay(date) };

  if (await prisma.dayClose.findUnique({ where: { date: day } })) {
    throw conflict('Day is already closed');
  }

  const [sales, returns, shifts] = await Promise.all([
    prisma.sale.findMany({
      where: { createdAt: range, isVoided: false },
      select: { paymentMode: true, totalAmount: true }
    }),
    prisma.return.aggregate({ where: { createdAt: range }, _sum: { refundAmount: true } }),
    prisma.shift.findMany({ where: { startedAt: range } })
  ]);

  const totals = sumByPaymentMode(sales);
  const openingCash = shifts.reduce((s, sh) => s + sh.openingCash, 0);
  const expectedCash = openingCash + totals.cashSales;
  const closingCash = shifts.reduce((s, sh) => s + (sh.closingCash ?? sh.openingCash), 0);

  const record = await prisma.dayClose.create({
    data: {
      date: day,
      totalSales: totals.totalSales,
      cashSales: totals.cashSales,
      upiSales: totals.upiSales,
      cardSales: totals.cardSales,
      creditSales: totals.creditSales,
      totalReturns: Number(returns._sum.refundAmount ?? 0),
      totalBills: totals.totalBills,
      openingCash,
      closingCash,
      expectedCash,
      difference: closingCash - expectedCash,
      closedBy: userId
    }
  });

  await logActivity({ userId, action: 'CLOSE', entity: 'DAY', entityId: record.id });
  return record;
}
