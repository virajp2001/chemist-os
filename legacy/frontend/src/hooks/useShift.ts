'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api-client';
import { queryKeys } from '@/lib/query-keys';

export interface Shift {
  shiftId: string;
  openingCash: number;
  startedAt: string;
  cashSales: number;
  upiSales: number;
  cardSales: number;
  creditSales: number;
  totalBills: number;
}

/** Current cashier's shift (cash drawer), stored in the backend. */
export function useShift() {
  const queryClient = useQueryClient();
  const invalidate = () => queryClient.invalidateQueries({ queryKey: queryKeys.shift.current });

  const currentShiftQuery = useQuery({
    queryKey: queryKeys.shift.current,
    queryFn: () => api.get<Shift | null>('/api/shift/current'),
    staleTime: 30_000
  });

  const startShiftMutation = useMutation({
    mutationFn: (openingCash: number) =>
      api.post<{ shiftId: string; openingCash: number; startedAt: string }>('/api/shift/start', { openingCash }),
    onSuccess: invalidate
  });

  const endShiftMutation = useMutation({
    mutationFn: (actualCash: number) => api.post('/api/shift/end', { actualCash }),
    onSuccess: invalidate
  });

  return {
    shift: currentShiftQuery.data,
    isLoading: currentShiftQuery.isLoading,
    isError: currentShiftQuery.isError,
    error: currentShiftQuery.error,
    startShift: startShiftMutation.mutate,
    isStarting: startShiftMutation.isPending,
    endShift: endShiftMutation.mutate,
    isEnding: endShiftMutation.isPending
  };
}
