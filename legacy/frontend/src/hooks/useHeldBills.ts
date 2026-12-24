'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api-client';
import { queryKeys } from '@/lib/query-keys';
import type { SaleCartItem } from '@/types';

export interface HeldBill {
  holdNumber: string;
  items: SaleCartItem[];
  customerId?: string;
  subtotal: number;
  discount: number;
  note?: string;
  heldAt: string;
}

/** Parked bills (stored in the backend, shared across counters). */
export function useHeldBills() {
  const queryClient = useQueryClient();
  const invalidate = () => queryClient.invalidateQueries({ queryKey: queryKeys.heldBills.all });

  const heldBillsQuery = useQuery({
    queryKey: queryKeys.heldBills.all,
    queryFn: () => api.get<HeldBill[]>('/api/pos/held-bills'),
    staleTime: 10_000
  });

  const resumeHeldBillMutation = useMutation({
    mutationFn: (holdNumber: string) => api.get<HeldBill>(`/api/pos/held-bills/${encodeURIComponent(holdNumber)}`),
    onSuccess: invalidate
  });

  const deleteHeldBillMutation = useMutation({
    mutationFn: (holdNumber: string) => api.delete(`/api/pos/held-bills/${encodeURIComponent(holdNumber)}`),
    onSuccess: invalidate
  });

  return {
    bills: heldBillsQuery.data ?? [],
    isLoading: heldBillsQuery.isLoading,
    isError: heldBillsQuery.isError,
    error: heldBillsQuery.error,
    resumeHeldBill: resumeHeldBillMutation.mutate,
    isResuming: resumeHeldBillMutation.isPending,
    deleteHeldBill: deleteHeldBillMutation.mutate,
    isDeleting: deleteHeldBillMutation.isPending
  };
}
