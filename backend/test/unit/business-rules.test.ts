import { describe, expect, it } from 'vitest';
import { agingBucket } from '@/modules/customers/customers.service';
import { sumByPaymentMode } from '@/modules/shifts/shifts.service';
import { totalStock } from '@/modules/inventory/inventory.service';
import { getSalesChartData } from '@/modules/dashboard/dashboard.service';
import { prismaMock } from '../helpers/prisma-mock';

describe('agingBucket', () => {
  it('is CURRENT when nothing is outstanding, however old', () => {
    expect(agingBucket(0, 400)).toBe('CURRENT');
  });

  it.each([
    [1, 'DUE_1_30'],
    [30, 'DUE_1_30'],
    [31, 'DUE_31_60'],
    [60, 'DUE_31_60'],
    [61, 'DUE_61_90'],
    [90, 'DUE_61_90'],
    [91, 'DUE_90_PLUS']
  ] as const)('%i days overdue -> %s', (days, bucket) => {
    expect(agingBucket(500, days)).toBe(bucket);
  });
});

describe('sumByPaymentMode', () => {
  it('splits totals by payment mode and counts bills', () => {
    const totals = sumByPaymentMode([
      { paymentMode: 'CASH', totalAmount: 100 },
      { paymentMode: 'CASH', totalAmount: 50 },
      { paymentMode: 'UPI', totalAmount: 200 },
      { paymentMode: 'CARD', totalAmount: 75 },
      { paymentMode: 'CREDIT', totalAmount: 300 }
    ]);
    expect(totals).toEqual({
      cashSales: 150,
      upiSales: 200,
      cardSales: 75,
      creditSales: 300,
      totalSales: 725,
      totalBills: 5
    });
  });

  it('returns zeros for no sales', () => {
    expect(sumByPaymentMode([]).totalBills).toBe(0);
  });
});

describe('totalStock', () => {
  it('sums quantity left across batches', () => {
    expect(totalStock([{ quantityLeft: 10 }, { quantityLeft: 0 }, { quantityLeft: 5 }])).toBe(15);
  });
});

describe('getSalesChartData', () => {
  it('matches profit to sales by calendar day (Date objects are distinct instances)', async () => {
    prismaMock.$queryRaw
      .mockResolvedValueOnce([{ date: new Date('2026-03-01'), sales: '500', bills: 3n }])
      .mockResolvedValueOnce([{ date: new Date('2026-03-01'), profit: '120.5' }]);

    expect(await getSalesChartData('7d')).toEqual([
      { date: new Date('2026-03-01'), sales: 500, profit: 120.5, bills: 3 }
    ]);
  });
});
