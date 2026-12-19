import 'server-only';
import { backendRequest } from '@/server/backend';

export type ChartPeriod = '7d' | '30d' | '3m';

export const getTodayStats = (token: string) => backendRequest<unknown>({ path: '/api/v1/dashboard/stats', token });

export const getSalesChartData = (token: string, period: ChartPeriod) =>
  backendRequest<unknown>({ path: '/api/v1/dashboard/sales-chart', token, query: { period } });

export const getTopMedicines = (token: string) =>
  backendRequest<unknown>({ path: '/api/v1/dashboard/top-medicines', token });

export const getAlerts = (token: string) => backendRequest<unknown>({ path: '/api/v1/dashboard/alerts', token });

export const getRecentSales = (token: string) =>
  backendRequest<unknown>({ path: '/api/v1/dashboard/recent-sales', token });

export const getTodayStockEntries = (token: string) =>
  backendRequest<unknown>({ path: '/api/v1/dashboard/stock-entries', token });
