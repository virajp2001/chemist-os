import 'server-only';
import type { CreateSaleInput } from '@/lib/validations/sale';
import type { SaleRecord } from '@/types';
import { backendRequest } from '@/server/backend';

export async function createSale(token: string, soldById: string, payload: CreateSaleInput): Promise<SaleRecord> {
  const subtotal = payload.items.reduce((sum, item) => sum + item.rate * item.quantity, 0);
  const discountAmount =
    payload.discountType === 'percent' ? (subtotal * payload.discountValue) / 100 : payload.discountValue;
  const total = subtotal - discountAmount + payload.taxAmount;
  const amountPaid =
    payload.paymentMode === 'CREDIT' ? payload.amountPaid : payload.paymentMode === 'CASH' ? payload.amountPaid : total;

  const sale = await backendRequest<{
    id: string;
    billNumber: string;
    invoiceNumber: string;
    totalAmount: number;
    grandTotal: number;
    paymentMode: string;
    createdAt: string;
    items: Array<{ medicineId: string; quantity: number; unitPrice: number }>;
  }>({
    path: '/api/v1/sales',
    token,
    method: 'POST',
    body: {
      customerId: payload.walkInSale ? undefined : payload.customerId,
      soldById,
      discountTotal: discountAmount,
      taxTotal: payload.taxAmount,
      items: payload.items.map((item) => ({
        medicineId: item.medicineId,
        quantity: item.quantity,
        unitPrice: item.rate,
        isLoose: item.unit === 'LOOSE',
        discount: 0,
        taxAmount: 0
      })),
      payment: {
        method: payload.paymentMode,
        amount: amountPaid,
        reference: payload.upiReference
      }
    }
  });

  return {
    id: sale.id,
    billNumber: sale.billNumber,
    invoiceNumber: sale.invoiceNumber,
    totalAmount: Number(sale.totalAmount),
    grandTotal: Number(sale.grandTotal),
    paymentMode: sale.paymentMode,
    createdAt: sale.createdAt,
    items: payload.items
  };
}

export async function listSales(token: string): Promise<SaleRecord[]> {
  const rows = await backendRequest<
    Array<{
      id: string;
      billNumber: string;
      invoiceNumber: string;
      totalAmount: number;
      grandTotal: number;
      paymentMode: string;
      createdAt: string;
      items?: Array<{ medicineId: string; quantity: number; unitPrice: number }>;
    }>
  >({ path: '/api/v1/sales', token });

  return rows.map((row) => ({
    id: row.id,
    billNumber: row.billNumber,
    invoiceNumber: row.invoiceNumber,
    totalAmount: Number(row.totalAmount),
    grandTotal: Number(row.grandTotal),
    paymentMode: row.paymentMode,
    createdAt: row.createdAt,
    items: (row.items ?? []).map((i) => ({
      medicineId: i.medicineId,
      medicineName: i.medicineId,
      quantity: i.quantity,
      unit: 'STRIP',
      rate: Number(i.unitPrice)
    }))
  }));
}

/** Full sale detail (items, batches, customer) by id or bill number. */
export function getSale(token: string, idOrBill: string) {
  return backendRequest<unknown>({ path: `/api/v1/sales/${encodeURIComponent(idOrBill)}`, token });
}
