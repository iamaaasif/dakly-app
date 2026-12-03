import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import type {
  ShopBillingChange,
  ShopBillingQuery,
  ShopBillingResponse,
} from '@dakly/contracts/admin-shop-billing';

import { adminApi } from '@/lib/api-client';
import { shopsKeys } from '@/lib/shops-keys';

const billingKey = (storeId: string) => ['shop-billing', storeId];
const billingPath = (storeId: string) => `stores/${storeId}/billing`;

export function useShopBilling(storeId: string, query: ShopBillingQuery) {
  const params = new URLSearchParams();
  if (query.invoiceCursor) params.set('invoiceCursor', query.invoiceCursor);
  if (query.paymentCursor) params.set('paymentCursor', query.paymentCursor);
  return useQuery({
    queryKey: [...billingKey(storeId), query],
    queryFn: () => adminApi<ShopBillingResponse>(`${billingPath(storeId)}?${params}`),
    retry: false,
  });
}

export function useShopBillingChange(storeId: string) {
  const cache = useQueryClient();
  return useMutation({
    mutationFn: (change: ShopBillingChange) =>
      adminApi<{ updated: true }>(`${billingPath(storeId)}/changes`, change),
    onSuccess: () =>
      Promise.all([
        cache.invalidateQueries({ queryKey: billingKey(storeId) }),
        cache.invalidateQueries({ queryKey: shopsKeys.detail(storeId) }),
      ]),
  });
}
