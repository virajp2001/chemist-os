import { parseBody, withAuth } from '@/server/api';
import { createReturnSchema } from '@/lib/validations/return';
import { processReturn } from '@/server/services/pos.service';

export const POST = withAuth(async ({ req, token }) => processReturn(token, await parseBody(req, createReturnSchema)), {
  message: 'Return processed successfully',
  status: 201,
  permission: 'pos.return'
});
