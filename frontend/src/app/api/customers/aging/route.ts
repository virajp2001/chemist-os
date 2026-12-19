import { withAuth } from '@/server/api';
import { getCustomerAging } from '@/server/services/customer.service';

export const GET = withAuth(({ token }) => getCustomerAging(token), { message: 'Customer aging loaded' });
