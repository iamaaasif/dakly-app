import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import type {
  ConnectNagadShop,
  NagadShopAccounts,
  NagadShopCredential,
} from '@dakly/contracts/payments';

import { useStoreRequest } from '@/lib/store-request';

export function useShopNagadAccounts() {
  const { contextTag, request } = useStoreRequest();
  return useQuery({
    queryKey: ['shop-nagad', contextTag],
    queryFn: ({ signal }) => request<NagadShopAccounts>('/payment-gateways/nagad', { signal }),
    enabled: Boolean(contextTag),
  });
}

export function useConnectShopNagad() {
  const { contextTag, request } = useStoreRequest();
  const client = useQueryClient();
  return useMutation({
    gcTime: 0,
    mutationFn: (body: ConnectNagadShop) =>
      request<NagadShopCredential>('/payment-gateways/nagad', { method: 'POST', body }),
    onSuccess: () => client.invalidateQueries({ queryKey: ['shop-nagad', contextTag] }),
  });
}
