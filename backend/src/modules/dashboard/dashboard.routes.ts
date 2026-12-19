import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { authorize } from '@/shared/authz';
import { validate } from '@/shared/validation';
import * as dashboardService from './dashboard.service';

const salesChartQuerySchema = z.object({
  period: z.enum(['7d', '30d', '3m']).default('7d')
});

export async function dashboardRoutes(app: FastifyInstance) {
  app.addHook('preHandler', authorize('CASHIER'));

  app.get('/summary', async () => dashboardService.getSummary());
  app.get('/stats', async () => dashboardService.getTodayStats());
  app.get('/alerts', async () => dashboardService.getAlerts());
  app.get('/recent-sales', async () => dashboardService.getRecentSales(10));
  app.get('/top-medicines', async () => dashboardService.getTopMedicines());
  app.get('/stock-entries', async () => dashboardService.getTodayStockEntries());

  app.get('/sales-chart', async (req) => {
    const { period } = validate(salesChartQuerySchema, req.query);
    return dashboardService.getSalesChartData(period);
  });
}
