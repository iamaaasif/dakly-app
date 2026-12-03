import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import type {
  MatchedSettlementResponse,
  ReconciliationLine,
  ReconciliationQueueResponse,
  SettlementLineActionInput,
  SettlementManualMatchInput,
  UnconfirmedSettlementResponse,
} from '@dakly/contracts/admin-reconciliation';
import type { StalledRefundsResponse } from '@dakly/contracts/admin-refunds';

import { adminApi } from '@/lib/api-client';

const queueKey = ['reconciliation-queue'] as const;
const unconfirmedKey = ['unconfirmed-settlements'] as const;
const matchedKey = ['matched-settlements'] as const;

function reportPage(report: 'matched' | 'unconfirmed', after: string | null) {
  return `reconciliation/${report}${after ? `?after=${after}` : ''}`;
}

export const useMatchedLines = () =>
  useInfiniteQuery({
    queryKey: matchedKey,
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) =>
      adminApi<MatchedSettlementResponse>(reportPage('matched', pageParam)),
    getNextPageParam: (page) => page.next,
  });

export const useUnconfirmedPayments = () =>
  useInfiniteQuery({
    queryKey: unconfirmedKey,
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) =>
      adminApi<UnconfirmedSettlementResponse>(reportPage('unconfirmed', pageParam)),
    getNextPageParam: (page) => page.next,
  });

export const useReconciliationQueue = () =>
  useQuery({
    queryKey: queueKey,
    queryFn: () => adminApi<ReconciliationQueueResponse>('reconciliation'),
  });

export function useCloseLine(lineId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (change: SettlementLineActionInput) =>
      adminApi<ReconciliationLine>(`reconciliation/lines/${lineId}`, change),
    onSuccess: () => client.invalidateQueries({ queryKey: queueKey }),
  });
}

export function useMatchLine(lineId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (change: SettlementManualMatchInput) =>
      adminApi<ReconciliationLine>(`reconciliation/lines/${lineId}/match`, change),
    onSuccess: () =>
      Promise.all(
        [queueKey, unconfirmedKey, matchedKey].map((queryKey) =>
          client.invalidateQueries({ queryKey }),
        ),
      ),
  });
}

export const useStalledRefunds = () =>
  useQuery({
    queryKey: ['stalled-refunds'],
    queryFn: () => adminApi<StalledRefundsResponse>('reconciliation/refunds'),
  });
