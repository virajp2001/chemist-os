import { z } from 'zod';

export const loginSchema = z.object({
  username: z.string().min(3),
  password: z.string().min(6),
  role: z.enum(['admin', 'pharmacist', 'cashier']).optional()
});

export type LoginInput = z.infer<typeof loginSchema>;
