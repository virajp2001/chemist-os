/**
 * Central React Query keys. Using one factory avoids typos and makes
 * cache invalidation predictable (e.g. invalidate `queryKeys.shift.current` after ending a shift).
 */
export const queryKeys = {
  dashboard: {
    stats: ['dashboard', 'stats'] as const,
    salesChart: (period: string) => ['dashboard', 'sales-chart', period] as const,
    alerts: ['dashboard', 'alerts'] as const,
    recentSales: ['dashboard', 'recent-sales'] as const,
    topMedicines: ['dashboard', 'top-medicines'] as const
  },
  shift: {
    current: ['shift', 'current'] as const
  },
  heldBills: {
    all: ['held-bills'] as const
  }
};
