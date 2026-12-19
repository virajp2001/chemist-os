import { z } from 'zod';
import { PaymentMode } from '@prisma/client';

export const customerSchema = z.object({
  name: z.string().min(2),
  phone: z.string().optional(),
  address: z.string().optional(),
  creditLimit: z.number().nonnegative().optional(),
  openingBalance: z.number().nonnegative().optional(),
  notes: z.string().optional(),
  isActive: z.boolean().optional(),
  doctorName: z.string().optional(),
  medicalNotes: z.string().optional()
});

export const customerPaymentSchema = z.object({
  amount: z.number().positive(),
  paymentMode: z.nativeEnum(PaymentMode),
  reference: z.string().optional(),
  note: z.string().optional(),
  saleId: z.string().optional()
});

export const reminderLogSchema = z.object({
  mode: z.enum(['CALL', 'SMS', 'VISIT', 'WHATSAPP']).default('CALL'),
  note: z.string().default('')
});

export const customerSaleParamsSchema = z.object({
  id: z.string().min(1),
  saleId: z.string().min(1)
});

export type CustomerInput = z.infer<typeof customerSchema>;
export type CustomerPaymentInput = z.infer<typeof customerPaymentSchema>;
export type ReminderLogInput = z.infer<typeof reminderLogSchema>;

export type AgingBucket = 'CURRENT' | 'DUE_1_30' | 'DUE_31_60' | 'DUE_61_90' | 'DUE_90_PLUS';
