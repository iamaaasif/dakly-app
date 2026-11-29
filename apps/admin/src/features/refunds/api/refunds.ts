import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import type {
  RefundablePaymentsResponse,
  RefundRequest,
  RefundResponse,
} from '@dakly/contracts/admin-refunds';

import { adminApi } from '@/lib/api-client';

const paymentsKey = (storeId: string) => ['refundable-payments', storeId] as const;

export const useRefundablePayments = (storeId: string) =>
  useQuery({
    queryKey: paymentsKey(storeId),
    queryFn: () => adminApi<RefundablePaymentsResponse>(`stores/${storeId}/refunds/payments`),
  });

export function useIssueRefund(storeId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: RefundRequest) =>
      adminApi<RefundResponse>(`stores/${storeId}/refunds`, input),
    onSettled: () => client.invalidateQueries({ queryKey: paymentsKey(storeId) }),
  });
}
