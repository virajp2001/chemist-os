import { z } from 'zod';

export const paymentModeSchema = z.enum(['CASH', 'UPI', 'CARD', 'CREDIT']);

export const customerPaymentSchema = z.object({
  amount: z.coerce.number().positive('Amount should be greater than 0'),
  paymentMode: paymentModeSchema,
  reference: z.string().optional(),
  note: z.string().optional()
});

export type CustomerPaymentInput = z.infer<typeof customerPaymentSchema>;
