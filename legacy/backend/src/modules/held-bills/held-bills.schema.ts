import { z } from 'zod';

export const holdBillSchema = z.object({
  items: z.array(z.record(z.string(), z.unknown())).min(1, 'Cannot hold an empty bill'),
  customerId: z.string().optional(),
  subtotal: z.number().nonnegative(),
  discount: z.number().nonnegative().default(0),
  note: z.string().optional()
});

export const holdNumberParamSchema = z.object({ holdNumber: z.string().min(1) });

export type HoldBillInput = z.infer<typeof holdBillSchema>;
