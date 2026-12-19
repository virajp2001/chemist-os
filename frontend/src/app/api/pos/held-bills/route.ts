import { withAuth } from '@/server/api';
import { listHeldBills } from '@/server/services/pos.service';

export const GET = withAuth(({ token }) => listHeldBills(token), { message: 'Held bills retrieved' });
