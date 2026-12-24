import { z } from 'zod';
import { PaymentMode } from '@prisma/client';

export const saleItemSchema = z.object({
  medicineId: z.string().min(1),
  quantity: z.number().int().positive(),
  unitPrice: z.number().nonnegative(),
  isLoose: z.boolean().optional(),
  discount: z.number().nonnegative().default(0),
  taxAmount: z.number().nonnegative().default(0)
});

export const createSaleSchema = z.object({
  customerId: z.string().optional(),
  soldById: z.string().min(1),
  discountTotal: z.number().nonnegative().default(0),
  taxTotal: z.number().nonnegative().default(0),
  items: z.array(saleItemSchema).min(1, 'At least one item is required'),
  payment: z.object({
    method: z.nativeEnum(PaymentMode),
    amount: z.number().nonnegative(),
    reference: z.string().optional()
  })
});

export type SaleItemInput = z.infer<typeof saleItemSchema>;
export type CreateSaleInput = z.infer<typeof createSaleSchema>;
