import { prisma } from '@/lib/prisma';
import { dateRange, daysFromNow } from '@/shared/dates';

export type DateRangeQuery = { from?: string; to?: string };

export function salesReport(q: DateRangeQuery) {
  return prisma.sale.findMany({
    where: { createdAt: dateRange(q.from, q.to) },
    include: { saleItems: true, customer: true }
  });
}

export function purchasesReport(q: DateRangeQuery) {
  return prisma.batch.findMany({
    where: { createdAt: dateRange(q.from, q.to) },
    include: { medicine: true, supplier: true }
  });
}

export async function profitLossReport(q: DateRangeQuery) {
  const range = dateRange(q.from, q.to);
  const [sales, purchases] = await Promise.all([
    prisma.sale.aggregate({ _sum: { totalAmount: true }, where: { createdAt: range } }),
    prisma.batch.aggregate({ _sum: { purchasePrice: true }, where: { createdAt: range } })
  ]);
  const revenue = Number(sales._sum.totalAmount ?? 0);
  const cogs = Number(purchases._sum.purchasePrice ?? 0);
  return { revenue, cogs, opex: 0, profitOrLoss: revenue - cogs };
}

export function expiryReport(days: number) {
  return prisma.batch.findMany({
    where: { expiryDate: { gte: new Date(), lte: daysFromNow(days) } },
    include: { medicine: true },
    orderBy: { expiryDate: 'asc' }
  });
}

export async function stockReport() {
  const stock = await prisma.batch.findMany();
  const totalValue = stock.reduce((sum, item) => sum + item.purchasePrice * item.quantityLeft, 0);
  return { totalItems: stock.length, totalValue, stock };
}

export function topSellingReport() {
  return prisma.saleItem.groupBy({
    by: ['medicineId'],
    _sum: { quantity: true },
    orderBy: { _sum: { quantity: 'desc' } },
    take: 10
  });
}

export async function gstReport(q: DateRangeQuery) {
  const gst = await prisma.sale.aggregate({ _sum: { taxAmount: true }, where: { createdAt: dateRange(q.from, q.to) } });
  return { totalTax: gst._sum.taxAmount ?? 0 };
}

export function customersReport() {
  return prisma.customer.findMany({ include: { sales: true }, orderBy: { createdAt: 'desc' } });
}

export function userActivityReport(q: DateRangeQuery) {
  return prisma.activityLog.findMany({
    where: { createdAt: dateRange(q.from, q.to) },
    include: { user: { select: { id: true, username: true, email: true, role: true } } },
    orderBy: { createdAt: 'desc' }
  });
}
