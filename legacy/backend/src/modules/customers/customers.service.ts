import { prisma } from '@/lib/prisma';
import { logActivity } from '@/shared/audit';
import { DAY_MS, dateRange } from '@/shared/dates';
import { badRequest, notFound } from '@/shared/errors';
import type { AgingBucket, CustomerInput, CustomerPaymentInput, ReminderLogInput } from './customers.schema';

// ---------------------------------------------------------------------------
// Ledger calculations
// ---------------------------------------------------------------------------

/**
 * Outstanding = credit sales total - (paid at sale time + later recovery entries).
 */
export async function getLedgerSummary(customerId: string) {
  const [creditSalesAgg, paymentsAgg] = await Promise.all([
    prisma.sale.aggregate({
      where: { customerId, isCredit: true, isVoided: false },
      _sum: { totalAmount: true, amountPaid: true }
    }),
    prisma.customerPayment.aggregate({ where: { customerId }, _sum: { amount: true } })
  ]);

  const totalCreditSales = Number(creditSalesAgg._sum.totalAmount ?? 0);
  const recoveredAmount = Number(creditSalesAgg._sum.amountPaid ?? 0) + Number(paymentsAgg._sum.amount ?? 0);
  const outstandingAmount = Math.max(0, totalCreditSales - recoveredAmount);

  return { totalCreditSales, recoveredAmount, outstandingAmount };
}

/** Recovery entries per sale id. */
async function getSalePaymentMap(customerId: string) {
  const entries = await prisma.customerPayment.groupBy({
    by: ['saleId'],
    where: { customerId },
    _sum: { amount: true }
  });

  const map = new Map<string, number>();
  for (const row of entries) {
    if (row.saleId) map.set(row.saleId, Number(row._sum.amount ?? 0));
  }
  return map;
}

export function agingBucket(outstandingAmount: number, daysDue: number): AgingBucket {
  if (outstandingAmount <= 0) return 'CURRENT';
  if (daysDue <= 30) return 'DUE_1_30';
  if (daysDue <= 60) return 'DUE_31_60';
  if (daysDue <= 90) return 'DUE_61_90';
  return 'DUE_90_PLUS';
}

// ---------------------------------------------------------------------------
// Queries
// ---------------------------------------------------------------------------

export async function getAgingReport() {
  const customers = await prisma.customer.findMany({ where: { isActive: true } });
  const now = Date.now();

  const rows = await Promise.all(
    customers.map(async (customer) => {
      const [oldestCreditSale, summary] = await Promise.all([
        prisma.sale.findFirst({
          where: { customerId: customer.id, isCredit: true, isVoided: false },
          orderBy: { createdAt: 'asc' },
          select: { createdAt: true }
        }),
        getLedgerSummary(customer.id)
      ]);

      const daysDue = oldestCreditSale ? Math.floor((now - oldestCreditSale.createdAt.getTime()) / DAY_MS) : 0;

      return {
        customerId: customer.id,
        customerName: customer.name,
        phone: customer.phone,
        outstandingAmount: summary.outstandingAmount,
        daysDue,
        bucket: agingBucket(summary.outstandingAmount, daysDue)
      };
    })
  );

  return rows.sort((a, b) => b.outstandingAmount - a.outstandingAmount);
}

export async function listCustomers() {
  const customers = await prisma.customer.findMany({
    orderBy: { createdAt: 'desc' },
    include: { _count: { select: { sales: true } } }
  });

  return Promise.all(
    customers.map(async (customer) => ({
      ...customer,
      totalSalesCount: customer._count.sales,
      ...(await getLedgerSummary(customer.id))
    }))
  );
}

export async function getCustomer(id: string) {
  const customer = await prisma.customer.findUnique({
    where: { id },
    include: {
      sales: {
        where: { isVoided: false },
        orderBy: { createdAt: 'desc' },
        take: 50,
        include: { saleItems: { include: { medicine: { select: { id: true, name: true } } } } }
      },
      payments: { orderBy: { createdAt: 'desc' }, take: 100 },
      _count: { select: { sales: true } }
    }
  });
  if (!customer) throw notFound('Customer not found');

  const [summary, salePaymentMap] = await Promise.all([getLedgerSummary(id), getSalePaymentMap(id)]);
  const totalPurchaseAmount = customer.sales.reduce((sum, sale) => sum + Number(sale.totalAmount), 0);

  const salesWithOutstanding = customer.sales.map((sale) => {
    const recoveredByEntries = Number(salePaymentMap.get(sale.id) ?? 0);
    const totalRecovered = Number(sale.amountPaid ?? 0) + recoveredByEntries;
    return {
      ...sale,
      recoveredByEntries,
      totalRecovered,
      outstandingAmount: Math.max(0, Number(sale.totalAmount) - totalRecovered)
    };
  });

  return {
    ...customer,
    sales: salesWithOutstanding,
    totalPurchaseAmount,
    totalSalesCount: customer._count.sales,
    ...summary
  };
}

export function getPurchaseHistory(customerId: string) {
  return prisma.sale.findMany({
    where: { customerId },
    include: { saleItems: { include: { medicine: { select: { id: true, name: true } } } } },
    orderBy: { createdAt: 'desc' }
  });
}

export function listPayments(customerId: string) {
  return prisma.customerPayment.findMany({ where: { customerId }, orderBy: { createdAt: 'desc' } });
}

type StatementEntry = {
  date: Date;
  type: 'SALE' | 'RECOVERY';
  ref: string;
  debit: number;
  credit: number;
  note?: string;
};

export async function getStatement(customerId: string, from?: string, to?: string) {
  const createdAt = dateRange(from, to);

  const [sales, payments, customer] = await Promise.all([
    prisma.sale.findMany({
      where: { customerId, isVoided: false, ...(createdAt ? { createdAt } : {}) },
      include: { saleItems: { include: { medicine: { select: { name: true } } } } },
      orderBy: { createdAt: 'asc' }
    }),
    prisma.customerPayment.findMany({
      where: { customerId, ...(createdAt ? { createdAt } : {}) },
      orderBy: { createdAt: 'asc' }
    }),
    prisma.customer.findUnique({ where: { id: customerId } })
  ]);

  if (!customer) throw notFound('Customer not found');

  const txns: StatementEntry[] = [
    ...sales.map((sale) => ({
      date: sale.createdAt,
      type: 'SALE' as const,
      ref: sale.billNumber,
      debit: Number(sale.totalAmount),
      credit: Number(sale.amountPaid),
      note: sale.saleItems.map((i) => `${i.medicine.name} x${i.quantity}`).join(', ')
    })),
    ...payments.map((p) => ({
      date: p.createdAt,
      type: 'RECOVERY' as const,
      ref: p.saleId ?? p.id,
      debit: 0,
      credit: Number(p.amount),
      note: p.note ?? undefined
    }))
  ].sort((a, b) => a.date.getTime() - b.date.getTime());

  let runningBalance = Number(customer.openingBalance ?? 0);
  const entries = txns.map((t) => {
    runningBalance += t.debit - t.credit;
    return { ...t, runningBalance };
  });

  return {
    customer: {
      id: customer.id,
      name: customer.name,
      phone: customer.phone,
      openingBalance: customer.openingBalance
    },
    from,
    to,
    entries,
    closingBalance: runningBalance
  };
}

// ---------------------------------------------------------------------------
// Commands
// ---------------------------------------------------------------------------

export async function createCustomer(input: CustomerInput, actorId?: string) {
  const created = await prisma.customer.create({
    data: {
      name: input.name,
      phone: input.phone,
      address: input.address,
      creditLimit: input.creditLimit ?? 0,
      openingBalance: input.openingBalance ?? 0,
      notes: input.notes,
      isActive: input.isActive ?? true
    }
  });
  await logActivity({ userId: actorId, action: 'CREATE', entity: 'CUSTOMER', entityId: created.id });
  return created;
}

export async function updateCustomer(id: string, input: CustomerInput, actorId?: string) {
  const updated = await prisma.customer.update({
    where: { id },
    data: {
      name: input.name,
      phone: input.phone,
      address: input.address,
      creditLimit: input.creditLimit,
      openingBalance: input.openingBalance,
      notes: input.notes,
      isActive: input.isActive
    }
  });
  await logActivity({ userId: actorId, action: 'UPDATE', entity: 'CUSTOMER', entityId: id });
  return updated;
}

async function recordPayment(
  customerId: string,
  saleId: string | undefined,
  input: CustomerPaymentInput,
  actorId: string
) {
  const created = await prisma.customerPayment.create({
    data: {
      customerId,
      saleId,
      amount: input.amount,
      paymentMode: input.paymentMode,
      reference: input.reference,
      note: input.note,
      collectedBy: actorId
    }
  });
  await logActivity({ userId: actorId, action: 'CREATE', entity: 'CUSTOMER_PAYMENT', entityId: created.id });
  return created;
}

/** General recovery against the customer's account (optionally tagged to a sale). */
export function addPayment(customerId: string, input: CustomerPaymentInput, actorId: string) {
  return recordPayment(customerId, input.saleId, input, actorId);
}

/** Bill-wise recovery: cannot exceed what is still due on that sale. */
export async function addSalePayment(customerId: string, saleId: string, input: CustomerPaymentInput, actorId: string) {
  const sale = await prisma.sale.findFirst({ where: { id: saleId, customerId, isVoided: false } });
  if (!sale) throw notFound('Sale not found for customer');

  const paidAgainstSale = await prisma.customerPayment.aggregate({
    where: { customerId, saleId },
    _sum: { amount: true }
  });

  const alreadyPaid = Number(sale.amountPaid ?? 0) + Number(paidAgainstSale._sum.amount ?? 0);
  const remaining = Math.max(0, Number(sale.totalAmount) - alreadyPaid);

  if (input.amount > remaining) {
    throw badRequest(`Amount exceeds pending due. Remaining: ${remaining}`);
  }

  return recordPayment(customerId, saleId, input, actorId);
}

export async function logReminder(customerId: string, input: ReminderLogInput, actorId: string) {
  await logActivity({
    userId: actorId,
    action: 'CREATE',
    entity: 'CUSTOMER_REMINDER',
    entityId: customerId,
    meta: { mode: input.mode, note: input.note }
  });
  return { ok: true };
}
