import { z } from 'zod';

export const returnItemSchema = z.object({
  medicineId: z.string().min(1),
  medicineName: z.string().min(1),
  batchId: z.string().min(1),
  quantity: z.number().int().positive(),
  originalQuantity: z.number().int().positive(),
  pricePerUnit: z.number().positive(),
  unit: z.enum(['STRIP', 'LOOSE']).default('STRIP')
});

export const createReturnSchema = z.object({
  billNumber: z.string().min(1),
  items: z.array(returnItemSchema).min(1),
  reason: z.enum(['WRONG_MEDICINE', 'DOCTOR_CHANGED', 'DAMAGED', 'EXPIRED', 'OTHER']),
  refundMode: z.enum(['CASH', 'UPI', 'CARD', 'CREDIT']).default('CASH'),
  notes: z.string().optional()
});

export type ReturnItem = z.infer<typeof returnItemSchema>;
export type CreateReturnInput = z.infer<typeof createReturnSchema>;
