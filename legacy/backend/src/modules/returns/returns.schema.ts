import { z } from 'zod';

export const createReturnSchema = z.object({
  saleId: z.string().min(1),
  reason: z.string().optional(),
  items: z
    .array(
      z.object({
        batchId: z.string().min(1),
        quantity: z.number().int().positive()
      })
    )
    .min(1, 'At least one item is required')
});

export type CreateReturnInput = z.infer<typeof createReturnSchema>;
