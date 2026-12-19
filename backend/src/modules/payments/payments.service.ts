import { prisma } from '@/lib/prisma';

/** Payments are captured as part of a sale; this lists the latest 200. */
export async function listPayments() {
  const sales = await prisma.sale.findMany({ orderBy: { createdAt: 'desc' }, take: 200 });
  return sales.map((s) => ({
    id: s.id,
    saleId: s.id,
    method: s.paymentMode,
    amount: s.amountPaid,
    reference: s.upiReference,
    createdAt: s.createdAt
  }));
}
