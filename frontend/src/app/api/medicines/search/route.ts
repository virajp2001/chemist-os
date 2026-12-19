import { withAuth } from '@/server/api';
import { searchMedicines } from '@/server/services/stock.service';

export const GET = withAuth(({ token, searchParams }) => searchMedicines(token, searchParams.get('q') ?? ''), {
  message: 'Medicines loaded'
});
