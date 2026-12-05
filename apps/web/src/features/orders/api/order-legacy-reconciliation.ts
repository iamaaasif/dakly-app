import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import type {
  LegacyOrderRecheckResult,
  LegacyOrderReconciliation,
  ReconcileLegacyOrderAdvance,
} from '@dakly/contracts/payments';

import { ordersKey } from '@/lib/order-entry/orders-key';
import { useStoreRequest } from '@/lib/store-request';

const reconciliationPath = (orderId: string) =>
  `/orders/${orderId}/payment-links/legacy-reconciliation`;

export function useLegacyOrderReconciliation(orderId: string, enabled: boolean) {
  const { contextTag, request } = useStoreRequest();
  return useQuery({
    queryKey: [...ordersKey, contextTag, 'legacy-reconciliation', orderId],
    queryFn: ({ signal }) =>
      request<LegacyOrderReconciliation>(reconciliationPath(orderId), { signal }),
    enabled: enabled && Boolean(contextTag),
  });
}

export function useReconcileLegacyOrderAdvance(
  orderId: string,
  onResult: (result: LegacyOrderReconciliation) => void,
) {
  const { contextTag, request } = useStoreRequest();
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: ReconcileLegacyOrderAdvance) =>
      request<LegacyOrderReconciliation>(reconciliationPath(orderId), { body }),
    onSuccess: async (result) => {
      onResult(result);
      await client.invalidateQueries({ queryKey: [...ordersKey, contextTag] });
    },
  });
}

export function useRequestLegacyNagadCheck(orderId: string) {
  const { contextTag, request } = useStoreRequest();
  const client = useQueryClient();
  return useMutation({
    mutationFn: () =>
      request<LegacyOrderRecheckResult>(`${reconciliationPath(orderId)}/recheck`, {
        method: 'POST',
      }),
    onSuccess: () =>
      client.invalidateQueries({
        queryKey: [...ordersKey, contextTag, 'legacy-reconciliation', orderId],
      }),
  });
}
