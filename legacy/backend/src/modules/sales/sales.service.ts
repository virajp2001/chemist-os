import { MovementType, type Sale, type SaleItem } from '@prisma/client';
import { prisma, type Tx } from '@/lib/prisma';
import { logActivity } from '@/shared/audit';
import { badRequest, notFound } from '@/shared/errors';
import { getActiveShiftId } from '@/modules/shifts/shifts.service';
import type { CreateSaleInput, SaleItemInput } from './sales.schema';

type SaleWithItems = Sale & { saleItems: SaleItem[] };

function toSaleSummary(s: SaleWithItems) {
  return {
    id: s.id,
    billNumber: s.billNumber,
    invoiceNumber: s.billNumber,
    totalAmount: s.totalAmount,
    grandTotal: s.totalAmount,
    paymentMode: s.paymentMode,
    createdAt: s.createdAt,
    items: s.saleItems.map((i) => ({ medicineId: i.medicineId, quantity: i.quantity, unitPrice: i.pricePerUnit }))
  };
}

export async function listSales() {
  const sales = await prisma.sale.findMany({ include: { saleItems: true }, orderBy: { createdAt: 'desc' } });
  return sales.map(toSaleSummary);
}

/** Look up a sale by id or bill number. */
export async function getSale(idOrBill: string) {
  const sale = await prisma.sale.findFirst({
    where: { OR: [{ id: idOrBill }, { billNumber: idOrBill }] },
    include: { customer: true, saleItems: { include: { medicine: true, batch: true } } }
  });
  if (!sale) throw notFound('Sale not found');

  return {
    id: sale.id,
    billNumber: sale.billNumber,
    invoiceNumber: sale.billNumber,
    subtotal: sale.subtotal,
    discountAmount: sale.discountAmount,
    taxAmount: sale.taxAmount,
    totalAmount: sale.totalAmount,
    paymentMode: sale.paymentMode,
    createdAt: sale.createdAt,
    customer: sale.customer ? { id: sale.customer.id, name: sale.customer.name, phone: sale.customer.phone } : null,
    items: sale.saleItems.map((item) => ({
      id: item.id,
      medicineId: item.medicineId,
      medicineName: item.medicine.name,
      batchId: item.batchId,
      batchNumber: item.batch.batchNumber,
      quantity: item.quantity,
      pricePerUnit: item.pricePerUnit,
      totalPrice: item.totalPrice
    }))
  };
}

type Allocation = { item: SaleItemInput; batchId: string };

/**
 * FEFO (first-expiry-first-out): take stock from the batches that expire soonest,
 * skipping expired ones. Throws if there is not enough sellable stock.
 */
async function allocateStock(tx: Tx, item: SaleItemInput, actorId: string) {
  const batches = await tx.batch.findMany({
    where: { medicineId: item.medicineId, quantityLeft: { gt: 0 }, expiryDate: { gte: new Date() } },
    orderBy: { expiryDate: 'asc' }
  });

  const allocations: Allocation[] = [];
  const movementIds: string[] = [];
  let remaining = item.quantity;

  for (const batch of batches) {
    if (remaining <= 0) break;
    const take = Math.min(batch.quantityLeft, remaining);
    if (take <= 0) continue;

    await tx.batch.update({ where: { id: batch.id }, data: { quantityLeft: { decrement: take } } });
    const movement = await tx.stockMovement.create({
      data: { batchId: batch.id, type: MovementType.OUT, quantity: -take, reason: 'SALE', userId: actorId }
    });

    allocations.push({ item: { ...item, quantity: take }, batchId: batch.id });
    movementIds.push(movement.id);
    remaining -= take;
  }

  if (remaining > 0) throw badRequest(`Insufficient stock for medicine ${item.medicineId}`);
  return { allocations, movementIds };
}

export async function createSale(input: CreateSaleInput, actorId: string) {
  const subtotal = input.items.reduce((s, i) => s + i.quantity * i.unitPrice, 0);
  const totalAmount = subtotal - input.discountTotal + input.taxTotal;
  const isCredit = input.payment.method === 'CREDIT';

  if (!isCredit && input.payment.amount < totalAmount) {
    throw badRequest('Paid amount cannot be less than total for non-credit sales');
  }
  if (input.payment.method === 'UPI' && !input.payment.reference) {
    throw badRequest('UPI reference is required for UPI payments');
  }

  const shiftId = await getActiveShiftId(actorId);

  const sale = await prisma.$transaction(async (tx) => {
    const allocations: Allocation[] = [];
    const movementIds: string[] = [];

    for (const item of input.items) {
      const result = await allocateStock(tx, item, actorId);
      allocations.push(...result.allocations);
      movementIds.push(...result.movementIds);
    }

    const createdSale = await tx.sale.create({
      data: {
        customerId: input.customerId,
        subtotal,
        discountAmount: input.discountTotal,
        taxAmount: input.taxTotal,
        totalAmount,
        paymentMode: input.payment.method,
        amountPaid: input.payment.amount,
        changeReturned: isCredit ? 0 : Math.max(0, input.payment.amount - totalAmount),
        upiReference: input.payment.method === 'UPI' ? input.payment.reference : undefined,
        isCredit,
        userId: actorId,
        shiftId,
        saleItems: {
          create: allocations.map((a) => ({
            medicineId: a.item.medicineId,
            batchId: a.batchId,
            quantity: a.item.quantity,
            isLoose: a.item.isLoose ?? false,
            pricePerUnit: a.item.unitPrice,
            totalPrice: a.item.quantity * a.item.unitPrice
          }))
        }
      },
      include: { saleItems: true }
    });

    // Link only the movements created for this sale.
    await tx.stockMovement.updateMany({ where: { id: { in: movementIds } }, data: { saleId: createdSale.id } });
    return createdSale;
  });

  await logActivity({ userId: actorId, action: 'CREATE', entity: 'SALE', entityId: sale.id });
  return toSaleSummary(sale);
}
