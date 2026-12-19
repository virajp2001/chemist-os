import { withAuth } from '@/server/api';
import { paginationSchema } from '@/lib/validations/common';
import { listSales } from '@/server/services/sales.service';
import { paginate } from '@/server/paginate';

export const GET = withAuth(
  async ({ token, searchParams }) => {
    const { page, limit } = paginationSchema.parse(Object.fromEntries(searchParams));
    const search = (searchParams.get('search') ?? '').toLowerCase();

    let rows = await listSales(token);
    if (search) rows = rows.filter((r) => (r.invoiceNumber ?? '').toLowerCase().includes(search));

    return paginate(rows, page, limit);
  },
  { message: 'Sales list loaded' }
);
