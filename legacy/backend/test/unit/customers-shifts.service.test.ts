import { describe, expect, it } from 'vitest';
import { prismaMock } from '../helpers/prisma-mock';
import { addSalePayment, getLedgerSummary } from '@/modules/customers/customers.service';
import { endShift, startShift } from '@/modules/shifts/shifts.service';

describe('customer ledger', () => {
  it('outstanding = credit sales - (paid at sale + recoveries), never negative', async () => {
    prismaMock.sale.aggregate.mockResolvedValue({ _sum: { totalAmount: 1000, amountPaid: 200 } });
    prismaMock.customerPayment.aggregate.mockResolvedValue({ _sum: { amount: 300 } });

    expect(await getLedgerSummary('c1')).toEqual({
      totalCreditSales: 1000,
      recoveredAmount: 500,
      outstandingAmount: 500
    });

    prismaMock.customerPayment.aggregate.mockResolvedValue({ _sum: { amount: 5000 } });
    expect((await getLedgerSummary('c1')).outstandingAmount).toBe(0);
  });

  it('refuses a bill-wise payment larger than what is still due', async () => {
    prismaMock.sale.findFirst.mockResolvedValue({ id: 's1', totalAmount: 500, amountPaid: 100 });
    prismaMock.customerPayment.aggregate.mockResolvedValue({ _sum: { amount: 150 } });

    await expect(addSalePayment('c1', 's1', { amount: 300, paymentMode: 'CASH' }, 'u1')).rejects.toMatchObject({
      statusCode: 400,
      message: 'Amount exceeds pending due. Remaining: 250'
    });
    expect(prismaMock.customerPayment.create).not.toHaveBeenCalled();
  });

  it('returns 404 when the sale does not belong to the customer', async () => {
    prismaMock.sale.findFirst.mockResolvedValue(null);
    await expect(addSalePayment('c1', 's1', { amount: 1, paymentMode: 'CASH' }, 'u1')).rejects.toMatchObject({
      statusCode: 404
    });
  });
});

describe('shifts', () => {
  it('does not allow two open shifts for the same cashier', async () => {
    prismaMock.shift.findFirst.mockResolvedValue({ id: 'open-shift' });
    await expect(startShift('u1', { openingCash: 500 })).rejects.toMatchObject({ statusCode: 409 });
  });

  it('reconciles the drawer: expected = opening cash + cash sales', async () => {
    const startedAt = new Date();
    prismaMock.shift.findFirst.mockResolvedValue({ id: 'sh1', openingCash: 1000, startedAt });
    prismaMock.sale.findMany.mockResolvedValue([
      { paymentMode: 'CASH', totalAmount: 400 },
      { paymentMode: 'UPI', totalAmount: 250 }
    ]);
    prismaMock.shift.update.mockImplementation(async ({ data }) => ({ id: 'sh1', openingCash: 1000, ...data }));

    const result = await endShift('u1', { actualCash: 1350 });

    expect(result).toMatchObject({
      expectedCash: 1400,
      actualCash: 1350,
      difference: -50,
      upiSales: 250,
      totalBills: 2
    });
    expect(prismaMock.shift.update.mock.calls[0][0].data.isActive).toBe(false);
  });

  it('returns 404 when ending without an open shift', async () => {
    prismaMock.shift.findFirst.mockResolvedValue(null);
    await expect(endShift('u1', { actualCash: 0 })).rejects.toMatchObject({ statusCode: 404 });
  });
});
