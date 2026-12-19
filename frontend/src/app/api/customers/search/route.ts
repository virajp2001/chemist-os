import { withAuth } from '@/server/api';
import { searchCustomers } from '@/server/services/customer.service';

export const GET = withAuth(({ token, searchParams }) => searchCustomers(token, searchParams.get('q') ?? ''), {
  message: 'Customers loaded'
});
