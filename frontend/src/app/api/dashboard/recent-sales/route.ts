import { withAuth } from '@/server/api';
import { getRecentSales } from '@/server/services/dashboard.service';

export const GET = withAuth(({ token }) => getRecentSales(token), { message: 'Recent sales loaded' });
