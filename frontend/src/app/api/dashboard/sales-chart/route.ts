import { z } from 'zod';
import { withAuth } from '@/server/api';
import { getSalesChartData } from '@/server/services/dashboard.service';

const periodSchema = z.enum(['7d', '30d', '3m']).catch('7d');

export const GET = withAuth(
  ({ token, searchParams }) => getSalesChartData(token, periodSchema.parse(searchParams.get('period'))),
  { message: 'Sales chart data loaded' }
);
