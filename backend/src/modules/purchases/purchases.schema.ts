import { z } from 'zod';

export const stockInSchema = z.object({
  medicineId: z.string().min(1),
  supplierId: z.string().optional(),
  batchNumber: z.string().min(1),
  expiryDate: z.string().datetime(),
  quantityIn: z.number().int().positive(),
  purchasePrice: z.number().positive(),
  mrp: z.number().positive(),
  sellingPrice: z.number().positive(),
  supplierInvoice: z.string().optional(),
  note: z.string().optional()
});

export type StockInInput = z.infer<typeof stockInSchema>;
