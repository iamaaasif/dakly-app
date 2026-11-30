import { useQuery } from '@tanstack/react-query';

import type { WalletBalancesResponse } from '@dakly/contracts/wallets';

import { useStoreRequest } from '@/lib/store-request';

export function useWalletBalances() {
  const { request, contextTag } = useStoreRequest();
  return useQuery({
    queryKey: ['billing', contextTag, 'wallets'] as const,
    queryFn: ({ signal }) => request<WalletBalancesResponse>('/wallets', { signal }),
    enabled: Boolean(contextTag),
    retry: false,
  });
}
