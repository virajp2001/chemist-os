import { withAuth } from '@/server/api';
import { getDayCloseStatus } from '@/server/services/pos.service';

export const GET = withAuth(({ token }) => getDayCloseStatus(token), { message: 'Day close status retrieved' });
