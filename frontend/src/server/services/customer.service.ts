import 'server-only';
import { backendRequest } from '@/server/backend';
import type { CustomerPaymentInput } from '@/lib/validations/customer';

export type Customer = {
  id: string;
  name: string;
  phone?: string;
  address?: string;
  creditLimit?: number;
  openingBalance?: number;
  notes?: string;
  isActive?: boolean;
  totalSalesCount?: number;
  totalCreditSales?: number;
  recoveredAmount?: number;
  outstandingAmount?: number;
  createdAt?: string;
};

export type CustomerSale = {
  id: string;
  billNumber: string;
  totalAmount: number;
  amountPaid: number;
  paymentMode: 'CASH' | 'UPI' | 'CARD' | 'CREDIT';
  isCredit: boolean;
  createdAt: string;
  saleItems: Array<{
    id: string;
    quantity: number;
    totalPrice: number;
    medicine: {
      id: string;
      name: string;
    };
  }>;
};

export type CustomerPaymentEntry = {
  id: string;
  customerId: string;
  amount: number;
  paymentMode: 'CASH' | 'UPI' | 'CARD' | 'CREDIT';
  reference?: string;
  note?: string;
  collectedBy: string;
  createdAt: string;
};

export type CustomerProfile = Customer & {
  totalPurchaseAmount: number;
  sales: CustomerSale[];
  payments: CustomerPaymentEntry[];
};

export async function searchCustomers(token: string, query: string): Promise<Customer[]> {
  const list = await backendRequest<Customer[]>({ path: '/api/v1/customers', token });
  const q = query.trim().toLowerCase();
  if (!q) return list.slice(0, 20);
  return list.filter((c) => [c.name, c.phone ?? ''].join(' ').toLowerCase().includes(q)).slice(0, 20);
}

export async function listCustomers(token: string): Promise<Customer[]> {
  return backendRequest<Customer[]>({ path: '/api/v1/customers', token });
}

export async function getCustomerProfile(token: string, customerId: string): Promise<CustomerProfile> {
  return backendRequest<CustomerProfile>({ path: `/api/v1/customers/${customerId}`, token });
}

export async function getCustomerPayments(token: string, customerId: string): Promise<CustomerPaymentEntry[]> {
  return backendRequest<CustomerPaymentEntry[]>({ path: `/api/v1/customers/${customerId}/payments`, token });
}

export async function createCustomerPayment(
  token: string,
  customerId: string,
  payload: { amount: number; paymentMode: 'CASH' | 'UPI' | 'CARD' | 'CREDIT'; reference?: string; note?: string }
): Promise<CustomerPaymentEntry> {
  return backendRequest<CustomerPaymentEntry>({
    path: `/api/v1/customers/${customerId}/payments`,
    token,
    method: 'POST',
    body: payload
  });
}

export async function createCustomer(
  token: string,
  payload: {
    name: string;
    phone?: string;
    address?: string;
    creditLimit?: number;
    openingBalance?: number;
    notes?: string;
  }
) {
  return backendRequest<Customer>({
    path: '/api/v1/customers',
    token,
    method: 'POST',
    body: {
      name: payload.name,
      phone: payload.phone,
      address: payload.address,
      creditLimit: payload.creditLimit,
      openingBalance: payload.openingBalance,
      notes: payload.notes
    }
  });
}

export type AgingBucket = 'CURRENT' | 'DUE_1_30' | 'DUE_31_60' | 'DUE_61_90' | 'DUE_90_PLUS';

export type CustomerAgingRow = {
  customerId: string;
  customerName: string;
  phone?: string;
  outstandingAmount: number;
  daysDue: number;
  bucket: AgingBucket;
};

export function getCustomerAging(token: string): Promise<CustomerAgingRow[]> {
  return backendRequest<CustomerAgingRow[]>({ path: '/api/v1/customers/aging', token });
}

/** Bill-wise recovery against one credit sale. */
export function createSalePayment(token: string, customerId: string, saleId: string, payload: CustomerPaymentInput) {
  return backendRequest<CustomerPaymentEntry>({
    path: `/api/v1/customers/${encodeURIComponent(customerId)}/sales/${encodeURIComponent(saleId)}/payments`,
    token,
    method: 'POST',
    body: payload
  });
}

export function getCustomerStatement(token: string, customerId: string, from?: string | null, to?: string | null) {
  return backendRequest<unknown>({
    path: `/api/v1/customers/${encodeURIComponent(customerId)}/statement`,
    token,
    query: { from, to }
  });
}

export function logCustomerReminder(
  token: string,
  customerId: string,
  payload: { mode?: 'CALL' | 'SMS' | 'VISIT' | 'WHATSAPP'; note?: string }
) {
  return backendRequest<{ ok: boolean }>({
    path: `/api/v1/customers/${encodeURIComponent(customerId)}/reminder-log`,
    token,
    method: 'POST',
    body: payload
  });
}
