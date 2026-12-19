import { parseBody, withAuth } from '@/server/api';
import { stockEntrySchema } from '@/lib/validations/stock';
import { createMedicine } from '@/server/services/stock.service';

export const POST = withAuth(async ({ req, token }) => createMedicine(token, await parseBody(req, stockEntrySchema)), {
  message: 'Medicine created',
  status: 201,
  permission: 'stock.add'
});
