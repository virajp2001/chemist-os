import { describe, expect, it, vi } from 'vitest';
import { backendRequest, BackendRequestError } from '@/server/backend';
import { paginate } from '@/server/paginate';
import { filterAndSortStock } from '@/server/services/stock.service';
import { createSale } from '@/server/services/sales.service';
import { processReturn } from '@/server/services/pos.service';
import { stockListQuerySchema } from '@/lib/validations/stock';
import type { MedicineItem } from '@/types';
import { mockFetchJson } from '../helpers/fetch';

describe('backendRequest', () => {
  it('calls BACKEND_URL with the bearer token and query params', async () => {
    const fetchMock = mockFetchJson([{ id: 1 }]);
    const data = await backendRequest({
      path: '/api/v1/dashboard/sales-chart',
      token: 'jwt',
      query: { period: '7d', x: '' }
    });

    expect(data).toEqual([{ id: 1 }]);
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(String(url)).toBe('http://backend.test/api/v1/dashboard/sales-chart?period=7d');
    expect((init!.headers as Record<string, string>).Authorization).toBe('Bearer jwt');
  });

  it("raises BackendRequestError carrying the backend's message and status", async () => {
    mockFetchJson({ error: 'Insufficient stock for medicine m1' }, 400);
    const err = await backendRequest({ path: '/api/v1/sales', token: 't', method: 'POST', body: {} }).catch((e) => e);
    expect(err).toBeInstanceOf(BackendRequestError);
    expect(err).toMatchObject({ status: 400, message: 'Insufficient stock for medicine m1' });
  });
});

describe('paginate', () => {
  it('slices pages and reports totals', () => {
    const rows = Array.from({ length: 45 }, (_, i) => i);
    expect(paginate(rows, 3, 20)).toEqual({ items: [40, 41, 42, 43, 44], total: 45, page: 3, limit: 20 });
  });
});

describe('filterAndSortStock', () => {
  const in10Days = new Date(Date.now() + 10 * 86_400_000).toISOString();
  const in300Days = new Date(Date.now() + 300 * 86_400_000).toISOString();
  const rows: MedicineItem[] = [
    { id: '1', name: 'Paracetamol', category: 'TABLET', stockQuantity: 0, minStockLevel: 10, expiryDate: in300Days },
    { id: '2', name: 'Amoxicillin', category: 'CAPSULE', stockQuantity: 5, minStockLevel: 10, expiryDate: in10Days },
    {
      id: '3',
      name: 'Cough Syrup',
      category: 'SYRUP',
      stockQuantity: 80,
      minStockLevel: 10,
      expiryDate: in300Days,
      manufacturer: 'Acme'
    }
  ];
  const run = (q: Record<string, string>) => filterAndSortStock(rows, stockListQuerySchema.parse(q)).map((m) => m.id);

  it('sorts by name by default', () => expect(run({})).toEqual(['2', '3', '1']));
  it('searches name and manufacturer', () => expect(run({ search: 'ACME' })).toEqual(['3']));
  it('filters by category', () => expect(run({ category: 'SYRUP' })).toEqual(['3']));
  it('filters out-of-stock', () => expect(run({ status: 'OUT_OF_STOCK' })).toEqual(['1']));
  it('filters low stock', () => expect(run({ status: 'LOW_STOCK' })).toEqual(['2']));
  it('filters expiring soon', () => expect(run({ status: 'EXPIRING' })).toEqual(['2']));
  it('sorts by stock descending', () => expect(run({ sortBy: 'stock', sortOrder: 'desc' })).toEqual(['3', '2', '1']));
});

describe('createSale (POS payload -> backend payload)', () => {
  it('converts a percent discount to an amount and maps cart items', async () => {
    const fetchMock = mockFetchJson({
      id: 's1',
      billNumber: 'B1',
      invoiceNumber: 'B1',
      totalAmount: 180,
      grandTotal: 180,
      paymentMode: 'CASH',
      createdAt: '2026-01-01',
      items: []
    });

    await createSale('jwt', 'user-1', {
      walkInSale: true,
      customerId: 'ignored-for-walk-in',
      items: [{ medicineId: 'm1', medicineName: 'Dolo', quantity: 4, unit: 'LOOSE', rate: 50 }],
      discountValue: 10,
      discountType: 'percent',
      taxAmount: 0,
      paymentMode: 'CASH',
      amountPaid: 200
    });

    const body = JSON.parse(fetchMock.mock.calls[0]![1]!.body as string);
    // Walk-in sales must not attach a customer, even if one was selected earlier.
    expect(body).not.toHaveProperty('customerId');
    expect(body).toMatchObject({
      soldById: 'user-1',
      discountTotal: 20,
      items: [{ medicineId: 'm1', quantity: 4, unitPrice: 50, isLoose: true }],
      payment: { method: 'CASH', amount: 200 }
    });
  });
});

describe('processReturn', () => {
  it('looks up the sale by bill number, then restocks the returned batches', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ id: 'sale-42' })))
      .mockResolvedValueOnce(new Response(JSON.stringify({ saleId: 'sale-42', returned: 1 })));
    vi.stubGlobal('fetch', fetchMock);

    const result = await processReturn('jwt', {
      billNumber: 'BILL 7',
      reason: 'DAMAGED',
      refundMode: 'CASH',
      items: [
        {
          medicineId: 'm',
          medicineName: 'M',
          batchId: 'b1',
          quantity: 2,
          originalQuantity: 3,
          pricePerUnit: 30,
          unit: 'STRIP'
        }
      ]
    });

    expect(String(fetchMock.mock.calls[0][0])).toBe('http://backend.test/api/v1/sales/BILL%207');
    expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toEqual({
      saleId: 'sale-42',
      reason: 'DAMAGED',
      items: [{ batchId: 'b1', quantity: 2 }]
    });
    expect(result).toEqual({ saleId: 'sale-42', returned: 1, refundAmount: 60 });
  });
});
