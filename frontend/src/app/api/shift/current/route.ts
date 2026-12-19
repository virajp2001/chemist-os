import { withAuth } from '@/server/api';
import { getCurrentShift } from '@/server/services/pos.service';

export const GET = withAuth(({ token }) => getCurrentShift(token), { message: 'Current shift retrieved' });
