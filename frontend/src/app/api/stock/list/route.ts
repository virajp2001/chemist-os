import { withAuth } from '@/server/api';
import { stockListQuerySchema } from '@/lib/validations/stock';
import { filterAndSortStock, listStock } from '@/server/services/stock.service';
import { paginate } from '@/server/paginate';

export const GET = withAuth(
  async ({ token, searchParams }) => {
    const query = stockListQuerySchema.parse(Object.fromEntries(searchParams));
    const rows = filterAndSortStock(await listStock(token), query);
    return paginate(rows, query.page, query.limit);
  },
  { message: 'Stock list loaded' }
);
