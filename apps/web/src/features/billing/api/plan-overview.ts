import { useQuery } from '@tanstack/react-query';

import type { AiUsage } from '@dakly/contracts/billing';

import type { BillingOverview, BillingPlans } from '../billing-data';
import { apiRequest } from '@/lib/api-client';
import { useStoreRequest } from '@/lib/store-request';

export function usePlanOverview() {
  const { request, contextTag } = useStoreRequest();
  return useQuery({
    queryKey: ['billing', contextTag, 'overview'] as const,
    queryFn: ({ signal }) => request<BillingOverview>('/billing/overview', { signal }),
    enabled: Boolean(contextTag),
    retry: false,
  });
}

export function usePlanCatalogue() {
  return useQuery({
    queryKey: ['billing', 'plans'] as const,
    queryFn: ({ signal }) => apiRequest<BillingPlans>('/plans', { signal }),
  });
}

export function useAiUsage() {
  const { request, contextTag } = useStoreRequest();
  return useQuery({
    queryKey: ['billing', contextTag, 'usage'] as const,
    queryFn: ({ signal }) => request<AiUsage>('/billing/usage', { signal }),
    enabled: Boolean(contextTag),
    retry: false,
  });
}
