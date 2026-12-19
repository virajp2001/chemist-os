import { z } from 'zod';
import { parseBody, withAuth } from '@/server/api';
import { holdBill } from '@/server/services/pos.service';

const holdBillSchema = z.object({
  items: z.array(z.record(z.string(), z.unknown())).min(1),
  customerId: z.string().optional(),
  subtotal: z.number().positive(),
  discount: z.number().nonnegative().default(0),
  note: z.string().optional()
});

export const POST = withAuth(async ({ req, token }) => holdBill(token, await parseBody(req, holdBillSchema)), {
  message: 'Bill held successfully',
  status: 201,
  permission: 'pos.hold'
});
