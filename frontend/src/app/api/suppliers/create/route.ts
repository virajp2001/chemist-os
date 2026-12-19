import { z } from 'zod';
import { parseBody, withAuth } from '@/server/api';
import { createSupplier } from '@/server/services/supplier.service';

const createSupplierSchema = z.object({
  name: z.string().trim().min(1, 'Supplier name is required'),
  contact: z.string().optional(),
  phone: z.string().optional(),
  email: z.string().email().optional()
});

export const POST = withAuth(
  async ({ req, token }) => createSupplier(token, await parseBody(req, createSupplierSchema)),
  { message: 'Supplier created', status: 201, permission: 'stock.add' }
);
