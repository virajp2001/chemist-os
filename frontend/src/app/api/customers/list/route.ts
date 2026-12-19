import { withAuth } from '@/server/api';
import { listCustomers } from '@/server/services/customer.service';

export const GET = withAuth(({ token }) => listCustomers(token), { message: 'Customers loaded' });
