import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import type {
  PendingRefundsResponse,
  RecordRefundRequest,
  RefundablePaymentsResponse,
  RefundRequest,
  RefundResponse,
  ResolveRefundRequest,
} from '@dakly/contracts/admin-refunds';

import { adminApi } from '@/lib/api-client';

const paymentsKey = (storeId: string) => ['refundable-payments', storeId] as const;

export const useRefundablePayments = (storeId: string) =>
  useQuery({
    queryKey: paymentsKey(storeId),
    queryFn: () => adminApi<RefundablePaymentsResponse>(`stores/${storeId}/refunds/payments`),
  });

const pendingKey = (storeId: string) => ['pending-refunds', storeId] as const;

export const usePendingRefunds = (storeId: string) =>
  useQuery({
    queryKey: pendingKey(storeId),
    queryFn: () => adminApi<PendingRefundsResponse>(`stores/${storeId}/refunds/pending`),
  });

// A gateway with no refund API (Nagad) takes the record path; the others call the gateway.
export function useIssueRefund(storeId: string, isManual: boolean) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: RefundRequest | RecordRefundRequest) =>
      adminApi<RefundResponse>(`stores/${storeId}/refunds${isManual ? '/record' : ''}`, input),
    onSettled: () =>
      Promise.all([
        client.invalidateQueries({ queryKey: paymentsKey(storeId) }),
        client.invalidateQueries({ queryKey: pendingKey(storeId) }),
      ]),
  });
}

export function useResolveRefund(storeId: string, refundId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: ResolveRefundRequest) =>
      adminApi<RefundResponse>(`stores/${storeId}/refunds/${refundId}/resolve`, input),
    onSettled: () =>
      Promise.all([
        client.invalidateQueries({ queryKey: paymentsKey(storeId) }),
        client.invalidateQueries({ queryKey: pendingKey(storeId) }),
      ]),
  });
}
