import { useMutation, useQuery } from '@tanstack/react-query';

import type {
  AiCreditPacksResponse,
  AiCreditPurchase,
  AiCreditQuote,
  AiCreditQuoteInput,
  StartAiCreditPurchaseInput,
} from '@dakly/contracts/ai-credits';

import { useStoreRequest } from '@/lib/store-request';

export function useCreditPacks() {
  const { request, contextTag } = useStoreRequest();
  return useQuery({
    queryKey: ['billing', contextTag, 'credit-packs'],
    queryFn: ({ signal }) => request<AiCreditPacksResponse>('/billing/ai-credit-packs', { signal }),
    enabled: Boolean(contextTag),
    retry: false,
  });
}

export function useCreditQuote() {
  const { request } = useStoreRequest();
  return useMutation({
    mutationFn: (body: AiCreditQuoteInput) =>
      request<AiCreditQuote>('/billing/ai-credit-quotes', { body }),
  });
}

export function useStartCreditPurchase() {
  const { request } = useStoreRequest();
  return useMutation({
    mutationFn: (body: StartAiCreditPurchaseInput) =>
      request<AiCreditPurchase>('/billing/ai-credit-purchases', { body }),
  });
}

export function useCreditPurchase(id: string) {
  const { request, contextTag } = useStoreRequest();
  return useQuery({
    queryKey: ['billing', contextTag, 'credit-purchase', id],
    queryFn: ({ signal }) =>
      request<AiCreditPurchase>(`/billing/ai-credit-purchases/${id}`, { signal }),
    enabled: Boolean(contextTag),
    refetchInterval: ({ state }) => {
      if (state.error) return false;
      if (state.data?.status === 'pending') return 3000;
      return state.data?.status === 'needs_review' ? 15000 : false;
    },
    retry: false,
  });
}
