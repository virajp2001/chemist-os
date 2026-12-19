import { withAuth } from '@/server/api';
import { getTodayStats } from '@/server/services/dashboard.service';

export const GET = withAuth(({ token }) => getTodayStats(token), { message: 'Dashboard stats loaded' });
