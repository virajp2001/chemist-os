import { z } from 'zod';

export const saleItemSchema = z.object({
  medicineId: z.string().min(1),
  medicineName: z.string().min(1),
  quantity: z.number().int().positive(),
  unit: z.enum(['STRIP', 'LOOSE']),
  rate: z.number().positive(),
  requiresRx: z.boolean().optional(),
  batchId: z.string().optional()
});

export const createSaleSchema = z
  .object({
    walkInSale: z.boolean().default(true),
    customerId: z.string().optional(),
    customerName: z.string().optional(),
    items: z.array(saleItemSchema).min(1),
    discountValue: z.number().nonnegative().default(0),
    discountType: z.enum(['amount', 'percent']).default('amount'),
    taxAmount: z.number().nonnegative().default(0),
    paymentMode: z.enum(['CASH', 'UPI', 'CREDIT', 'CARD']),
    amountPaid: z.number().nonnegative(),
    upiReference: z.string().optional()
  })
  .superRefine((value, ctx) => {
    if (!value.walkInSale && !value.customerId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Customer is required for non walk-in sale',
        path: ['customerId']
      });
    }

    const subtotal = value.items.reduce((sum, item) => sum + item.quantity * item.rate, 0);
    const discountAmount =
      value.discountType === 'percent' ? (subtotal * value.discountValue) / 100 : value.discountValue;
    const total = Math.max(0, subtotal - discountAmount + value.taxAmount);

    if (value.paymentMode !== 'CREDIT' && value.amountPaid < total) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Amount paid cannot be less than grand total',
        path: ['amountPaid']
      });
    }

    if (value.paymentMode === 'UPI' && !value.upiReference?.trim()) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'UPI reference is required',
        path: ['upiReference']
      });
    }
  });

export type CreateSaleInput = z.infer<typeof createSaleSchema>;
