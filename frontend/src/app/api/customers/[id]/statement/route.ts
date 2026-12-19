import { withAuth } from '@/server/api';
import { getCustomerStatement } from '@/server/services/customer.service';

export const GET = withAuth<{ id: string }>(
  ({ token, params, searchParams }) =>
    getCustomerStatement(token, params.id, searchParams.get('from'), searchParams.get('to')),
  { message: 'Customer statement loaded' }
);
