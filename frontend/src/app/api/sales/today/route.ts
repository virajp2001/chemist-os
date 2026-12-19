import { withAuth } from '@/server/api';
import { listSales } from '@/server/services/sales.service';

export const GET = withAuth(
  async ({ token }) => {
    const start = new Date();
    start.setHours(0, 0, 0, 0);
    const rows = await listSales(token);
    return rows.filter((r) => new Date(r.createdAt) >= start);
  },
  { message: 'Today sales loaded' }
);
