import { z } from 'zod';

export const supplierSchema = z.object({
  name: z.string().min(2),
  contact: z.string().optional(),
  phone: z.string().optional(),
  email: z.string().email().optional(),
  gstNumber: z.string().optional(),
  address: z.string().optional()
});

export type SupplierInput = z.infer<typeof supplierSchema>;
