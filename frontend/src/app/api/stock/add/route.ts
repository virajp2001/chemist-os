import { parseBody, withAuth } from '@/server/api';
import { stockEntrySchema } from '@/lib/validations/stock';
import { addStockEntry } from '@/server/services/stock.service';

export const POST = withAuth(async ({ req, token }) => addStockEntry(token, await parseBody(req, stockEntrySchema)), {
  message: 'Stock added successfully',
  status: 201,
  permission: 'stock.add'
});
