import { describe, expect, it } from 'vitest';
import { expiryStatus, marginPercent, stockStatus } from '@/lib/utils/stock';
import { toNumber } from '@/lib/utils/currency';
import { createSaleSchema } from '@/lib/validations/sale';
import { stockListQuerySchema, updateMedicineSchema } from '@/lib/validations/stock';
import { customerPaymentSchema } from '@/lib/validations/customer';
import { paginationSchema } from '@/lib/validations/common';

const days = (n: number) => new Date(Date.now() + n * 86_400_000 + 3_600_000);

describe('stock utilities', () => {
  it('marginPercent', () => {
    expect(marginPercent(100, 125)).toBe(25);
    expect(marginPercent(0, 50)).toBe(0);
  });

  it('stockStatus', () => {
    expect(stockStatus(0, 10)).toBe('out');
    expect(stockStatus(10, 10)).toBe('low');
    expect(stockStatus(11, 10)).toBe('ok');
  });

  it('expiryStatus', () => {
    expect(expiryStatus(days(-2))).toBe('expired');
    expect(expiryStatus(days(10))).toBe('soon');
    expect(expiryStatus(days(60))).toBe('warning');
    expect(expiryStatus(days(200))).toBe('ok');
  });

  it('toNumber never returns NaN', () => {
    expect(toNumber('12.5')).toBe(12.5);
    expect(toNumber('abc')).toBe(0);
    expect(toNumber(undefined)).toBe(0);
  });
});

describe('createSaleSchema (POS checkout rules)', () => {
  const item = { medicineId: 'm1', medicineName: 'Dolo', quantity: 2, unit: 'STRIP' as const, rate: 50 };

  it('accepts a fully paid cash sale', () => {
    expect(createSaleSchema.safeParse({ items: [item], paymentMode: 'CASH', amountPaid: 100 }).success).toBe(true);
  });

  it('rejects under-payment unless on credit', () => {
    const cash = createSaleSchema.safeParse({ items: [item], paymentMode: 'CASH', amountPaid: 50 });
    expect(cash.success).toBe(false);
    expect(cash.error?.issues[0].message).toBe('Amount paid cannot be less than grand total');

    const credit = createSaleSchema.safeParse({ items: [item], paymentMode: 'CREDIT', amountPaid: 0 });
    expect(credit.success).toBe(true);
  });

  it('applies percentage discounts before checking payment', () => {
    const r = createSaleSchema.safeParse({
      items: [item],
      paymentMode: 'CASH',
      amountPaid: 90,
      discountType: 'percent',
      discountValue: 10
    });
    expect(r.success).toBe(true);
  });

  it('requires a customer for non walk-in sales and a reference for UPI', () => {
    const r = createSaleSchema.safeParse({ items: [item], walkInSale: false, paymentMode: 'UPI', amountPaid: 100 });
    const messages = r.error?.issues.map((i) => i.message);
    expect(messages).toContain('Customer is required for non walk-in sale');
    expect(messages).toContain('UPI reference is required');
  });

  it('rejects an empty cart', () => {
    expect(createSaleSchema.safeParse({ items: [], paymentMode: 'CASH', amountPaid: 0 }).success).toBe(false);
  });
});

describe('query and body schemas', () => {
  it('stockListQuerySchema falls back to safe defaults for bad input', () => {
    expect(stockListQuerySchema.parse({ status: 'HACK', sortBy: 'drop table', page: '-3', limit: '9999' })).toEqual({
      search: '',
      category: 'ALL',
      status: 'ALL',
      sortBy: 'name',
      sortOrder: 'asc',
      page: 1,
      limit: 20
    });
  });

  it('stockListQuerySchema lower-cases the search', () => {
    expect(stockListQuerySchema.parse({ search: 'DOLO' }).search).toBe('dolo');
  });

  it('paginationSchema coerces strings', () => {
    expect(paginationSchema.parse({ page: '3', limit: '50' })).toEqual({ page: 3, limit: 50 });
  });

  it('customerPaymentSchema coerces amount and rejects zero', () => {
    expect(customerPaymentSchema.parse({ amount: '250', paymentMode: 'UPI' }).amount).toBe(250);
    expect(customerPaymentSchema.safeParse({ amount: 0, paymentMode: 'CASH' }).success).toBe(false);
  });

  it('updateMedicineSchema strips fields that must not be edited directly', () => {
    expect(updateMedicineSchema.parse({ name: 'New', stockQuantity: 999, isActive: false })).toEqual({ name: 'New' });
  });
});
