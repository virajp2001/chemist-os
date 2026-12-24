import { beforeEach, describe, expect, it } from 'vitest';
import { prismaMock } from '../helpers/prisma-mock';
import { createSale } from '@/modules/sales/sales.service';
import type { CreateSaleInput } from '@/modules/sales/sales.schema';

const future = (days: number) => new Date(Date.now() + days * 86_400_000);

function saleInput(overrides: Partial<CreateSaleInput> = {}): CreateSaleInput {
  return {
    soldById: 'cashier-1',
    discountTotal: 0,
    taxTotal: 0,
    items: [{ medicineId: 'med-1', quantity: 15, unitPrice: 10, discount: 0, taxAmount: 0 }],
    payment: { method: 'CASH', amount: 150 },
    ...overrides
  };
}

describe('createSale', () => {
  beforeEach(() => {
    prismaMock.shift.findFirst.mockResolvedValue(null);
    prismaMock.stockMovement.create.mockImplementation(async ({ data }) => ({ id: `mv-${data.batchId}` }));
    prismaMock.sale.create.mockImplementation(async ({ data }) => ({
      id: 'sale-1',
      billNumber: 'B-1',
      totalAmount: data.totalAmount,
      paymentMode: data.paymentMode,
      createdAt: new Date(),
      saleItems: data.saleItems.create.map((i: Record<string, unknown>) => ({ ...i, pricePerUnit: i.pricePerUnit }))
    }));
  });

  it('allocates stock first-expiry-first-out across batches', async () => {
    // The query orders by expiry ascending; the service must take from them in that order.
    prismaMock.batch.findMany.mockResolvedValue([
      { id: 'batch-soon', quantityLeft: 10, expiryDate: future(10) },
      { id: 'batch-later', quantityLeft: 20, expiryDate: future(200) }
    ]);

    const sale = await createSale(saleInput(), 'cashier-1');

    expect(prismaMock.batch.update).toHaveBeenNthCalledWith(1, {
      where: { id: 'batch-soon' },
      data: { quantityLeft: { decrement: 10 } }
    });
    expect(prismaMock.batch.update).toHaveBeenNthCalledWith(2, {
      where: { id: 'batch-later' },
      data: { quantityLeft: { decrement: 5 } }
    });
    expect(sale.items).toEqual([
      { medicineId: 'med-1', quantity: 10, unitPrice: 10 },
      { medicineId: 'med-1', quantity: 5, unitPrice: 10 }
    ]);
    // Only this sale's movements are linked to it.
    expect(prismaMock.stockMovement.updateMany).toHaveBeenCalledWith({
      where: { id: { in: ['mv-batch-soon', 'mv-batch-later'] } },
      data: { saleId: 'sale-1' }
    });
  });

  it('only queries non-expired batches that have stock', async () => {
    prismaMock.batch.findMany.mockResolvedValue([{ id: 'b', quantityLeft: 50, expiryDate: future(5) }]);
    await createSale(saleInput(), 'cashier-1');

    const where = prismaMock.batch.findMany.mock.calls[0][0].where;
    expect(where.quantityLeft).toEqual({ gt: 0 });
    expect(where.expiryDate.gte).toBeInstanceOf(Date);
  });

  it('rejects the sale when stock is insufficient', async () => {
    prismaMock.batch.findMany.mockResolvedValue([{ id: 'b', quantityLeft: 3, expiryDate: future(5) }]);
    await expect(createSale(saleInput(), 'cashier-1')).rejects.toMatchObject({
      statusCode: 400,
      message: expect.stringContaining('Insufficient stock')
    });
    expect(prismaMock.sale.create).not.toHaveBeenCalled();
  });

  it('rejects under-payment for non-credit sales before touching stock', async () => {
    await expect(
      createSale(saleInput({ payment: { method: 'CASH', amount: 100 } }), 'cashier-1')
    ).rejects.toMatchObject({ statusCode: 400 });
    expect(prismaMock.batch.findMany).not.toHaveBeenCalled();
  });

  it('allows partial payment on credit sales', async () => {
    prismaMock.batch.findMany.mockResolvedValue([{ id: 'b', quantityLeft: 50, expiryDate: future(5) }]);
    await createSale(saleInput({ payment: { method: 'CREDIT', amount: 0 } }), 'cashier-1');
    expect(prismaMock.sale.create.mock.calls[0][0].data).toMatchObject({ isCredit: true, changeReturned: 0 });
  });

  it('requires a UPI reference for UPI payments', async () => {
    await expect(createSale(saleInput({ payment: { method: 'UPI', amount: 150 } }), 'cashier-1')).rejects.toMatchObject(
      { statusCode: 400, message: 'UPI reference is required for UPI payments' }
    );
  });

  it('computes total = subtotal - discount + tax and the change due', async () => {
    prismaMock.batch.findMany.mockResolvedValue([{ id: 'b', quantityLeft: 50, expiryDate: future(5) }]);
    await createSale(saleInput({ discountTotal: 20, taxTotal: 5, payment: { method: 'CASH', amount: 200 } }), 'c');
    expect(prismaMock.sale.create.mock.calls[0][0].data).toMatchObject({
      subtotal: 150,
      totalAmount: 135,
      changeReturned: 65
    });
  });

  it("tags the sale with the cashier's active shift", async () => {
    prismaMock.shift.findFirst.mockResolvedValue({ id: 'shift-9' });
    prismaMock.batch.findMany.mockResolvedValue([{ id: 'b', quantityLeft: 50, expiryDate: future(5) }]);
    await createSale(saleInput(), 'cashier-1');
    expect(prismaMock.sale.create.mock.calls[0][0].data.shiftId).toBe('shift-9');
  });
});
