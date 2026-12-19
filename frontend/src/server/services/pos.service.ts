import 'server-only';
import { backendRequest } from '@/server/backend';
import type { CreateReturnInput } from '@/lib/validations/return';

// ---------------------------------------------------------------------------
// Shifts (cash drawer) — persisted in the backend `Shift` table, one per cashier.
// ---------------------------------------------------------------------------

export type CurrentShift = {
  shiftId: string;
  openingCash: number;
  startedAt: string;
  cashSales: number;
  upiSales: number;
  cardSales: number;
  creditSales: number;
  totalBills: number;
};

export type ShiftSummary = {
  shiftId: string;
  openingCash: number;
  expectedCash: number;
  actualCash: number;
  difference: number;
  cashSales: number;
  upiSales: number;
  totalBills: number;
  endedAt: string;
};

export const getCurrentShift = (token: string) =>
  backendRequest<CurrentShift | null>({ path: '/api/v1/shifts/current', token });

export const startShift = (token: string, openingCash: number) =>
  backendRequest<{ shiftId: string; openingCash: number; startedAt: string }>({
    path: '/api/v1/shifts/start',
    token,
    method: 'POST',
    body: { openingCash }
  });

export const endShift = (token: string, actualCash: number) =>
  backendRequest<ShiftSummary>({ path: '/api/v1/shifts/end', token, method: 'POST', body: { actualCash } });

// ---------------------------------------------------------------------------
// Held (parked) bills — persisted in the backend `HeldBill` table.
// ---------------------------------------------------------------------------

export type HeldBill = {
  holdNumber: string;
  items: unknown[];
  customerId?: string;
  subtotal: number;
  discount: number;
  note?: string;
  heldAt: string;
};

export type HoldBillInput = {
  items: unknown[];
  customerId?: string;
  subtotal: number;
  discount: number;
  note?: string;
};

export const listHeldBills = (token: string) => backendRequest<HeldBill[]>({ path: '/api/v1/held-bills', token });

export const holdBill = (token: string, input: HoldBillInput) =>
  backendRequest<{ holdNumber: string }>({ path: '/api/v1/held-bills', token, method: 'POST', body: input });

export const resumeHeldBill = (token: string, holdNumber: string) =>
  backendRequest<Omit<HeldBill, 'holdNumber' | 'heldAt'>>({
    path: `/api/v1/held-bills/${encodeURIComponent(holdNumber)}`,
    token
  });

export const deleteHeldBill = (token: string, holdNumber: string) =>
  backendRequest<{ success: boolean }>({
    path: `/api/v1/held-bills/${encodeURIComponent(holdNumber)}`,
    token,
    method: 'DELETE'
  });

// ---------------------------------------------------------------------------
// Returns
// ---------------------------------------------------------------------------

export const getSaleForReturn = (token: string, billOrId: string) =>
  backendRequest<unknown>({ path: `/api/v1/sales/${encodeURIComponent(billOrId)}`, token });

/** Looks up the original sale by bill number, then restocks the returned batches. */
export async function processReturn(token: string, input: CreateReturnInput) {
  const sale = await backendRequest<{ id: string }>({
    path: `/api/v1/sales/${encodeURIComponent(input.billNumber)}`,
    token
  });

  const result = await backendRequest<{ saleId: string; returned: number }>({
    path: '/api/v1/returns',
    token,
    method: 'POST',
    body: {
      saleId: sale.id,
      reason: input.reason,
      items: input.items.map((item) => ({ batchId: item.batchId, quantity: item.quantity }))
    }
  });

  const refundAmount = input.items.reduce((sum, item) => sum + item.quantity * item.pricePerUnit, 0);
  return { ...result, refundAmount };
}

// ---------------------------------------------------------------------------
// Day close
// ---------------------------------------------------------------------------

export const getDayCloseStatus = (token: string) =>
  backendRequest<{ isClosed: boolean; lastClosedAt: string | null; totalShifts: number }>({
    path: '/api/v1/day-close/status',
    token
  });

export const closeDay = (token: string) =>
  backendRequest<unknown>({ path: '/api/v1/day-close', token, method: 'POST' });
