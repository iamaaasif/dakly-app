import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import type {
  ConnectNagadShop,
  NagadShopAccounts,
  NagadShopCredential,
  ReplaceNagadShop,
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
  return useShopNagadWrite<ConnectNagadShop>('/payment-gateways/nagad');
}

export function useReplaceShopNagad(credentialId: string) {
  return useShopNagadWrite<ReplaceNagadShop>(
    `/payment-gateways/nagad/${encodeURIComponent(credentialId)}/replace`,
  );
}

function useShopNagadWrite<Body extends ReplaceNagadShop>(path: string) {
  const { contextTag, request } = useStoreRequest();
  const client = useQueryClient();
  return useMutation({
    gcTime: 0,
    mutationFn: (body: Body) => request<NagadShopCredential>(path, { method: 'POST', body }),
    onSuccess: () => client.invalidateQueries({ queryKey: ['shop-nagad', contextTag] }),
  });
}
