'use client';

import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api-client';
import { queryKeys } from '@/lib/query-keys';
import type { DashboardAlerts, DashboardStats, RecentSale, SalesChartPoint, TopMedicine } from '@/types/dashboard';

type ChartPeriod = '7d' | '30d' | '3m';

// All requests go through this app's /api routes, which attach the backend token server-side.

export function useDashboardStats() {
  return useQuery({
    queryKey: queryKeys.dashboard.stats,
    queryFn: () => api.get<DashboardStats>('/api/dashboard/stats'),
    staleTime: 30_000,
    refetchInterval: 30_000,
    refetchOnWindowFocus: true
  });
}

export function useSalesChart(period: ChartPeriod = '7d') {
  return useQuery({
    queryKey: queryKeys.dashboard.salesChart(period),
    queryFn: () => api.get<SalesChartPoint[]>('/api/dashboard/sales-chart', { period }),
    staleTime: 30_000
  });
}

export function useAlerts() {
  return useQuery({
    queryKey: queryKeys.dashboard.alerts,
    queryFn: () => api.get<DashboardAlerts>('/api/dashboard/alerts'),
    staleTime: 30_000,
    refetchInterval: 60_000,
    refetchOnWindowFocus: true
  });
}

export function useRecentSales() {
  return useQuery({
    queryKey: queryKeys.dashboard.recentSales,
    queryFn: () => api.get<RecentSale[]>('/api/dashboard/recent-sales'),
    staleTime: 30_000,
    refetchInterval: 30_000,
    refetchOnWindowFocus: true
  });
}

export function useTopMedicines() {
  return useQuery({
    queryKey: queryKeys.dashboard.topMedicines,
    queryFn: () => api.get<TopMedicine[]>('/api/dashboard/top-medicines'),
    staleTime: 30_000
  });
}
