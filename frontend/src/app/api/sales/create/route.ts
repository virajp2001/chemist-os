import { parseBody, withAuth } from '@/server/api';
import { createSaleSchema } from '@/lib/validations/sale';
import { createSale } from '@/server/services/sales.service';

export const POST = withAuth(
  async ({ req, token, userId }) => createSale(token, userId, await parseBody(req, createSaleSchema)),
  { message: 'Sale created', status: 201, permission: 'pos.sale' }
);
