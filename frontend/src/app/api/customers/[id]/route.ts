import { withAuth } from '@/server/api';
import { getCustomerProfile } from '@/server/services/customer.service';

export const GET = withAuth<{ id: string }>(({ token, params }) => getCustomerProfile(token, params.id), {
  message: 'Customer profile loaded'
});
