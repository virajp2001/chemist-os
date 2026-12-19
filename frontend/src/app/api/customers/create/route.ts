import { z } from 'zod';
import { parseBody, withAuth } from '@/server/api';
import { createCustomer } from '@/server/services/customer.service';

const createCustomerSchema = z.object({
  name: z.string().trim().min(1, 'Customer name is required'),
  phone: z.string().optional(),
  address: z.string().optional()
});

export const POST = withAuth(
  async ({ req, token }) => createCustomer(token, await parseBody(req, createCustomerSchema)),
  { message: 'Customer created', status: 201 }
);
