import { withAuth } from '@/server/api';
import { listTodayStockEntries } from '@/server/services/stock.service';

export const GET = withAuth(({ token }) => listTodayStockEntries(token), { message: 'Today stock entries loaded' });
