import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import type {
  OrderPaymentLink,
  RecordedShopRefund,
  RecordShopRefund,
} from '@dakly/contracts/payments';

import { ordersKey } from '@/lib/order-entry/orders-key';
import { useStoreRequest } from '@/lib/store-request';

const paymentLinksKey = (contextTag: string | undefined, orderId: string) =>
  [...ordersKey, contextTag, 'payment-links', orderId] as const;

export function useOrderPaymentLinks(orderId: string, enabled: boolean) {
  const { contextTag, request } = useStoreRequest();
  return useQuery({
    queryKey: paymentLinksKey(contextTag, orderId),
    queryFn: ({ signal }) =>
      request<OrderPaymentLink[]>(`/orders/${orderId}/payment-links`, { signal }),
    enabled: enabled && Boolean(contextTag),
  });
}

export function useRecordOrderRefund(orderId: string, intentId: string, onRecorded: () => void) {
  const { contextTag, request } = useStoreRequest();
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: RecordShopRefund) =>
      request<RecordedShopRefund>(`/orders/${orderId}/payment-links/${intentId}/refunds`, { body }),
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: [...ordersKey, contextTag] });
      onRecorded();
    },
  });
}
