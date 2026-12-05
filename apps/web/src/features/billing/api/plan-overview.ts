import { useQuery } from '@tanstack/react-query';

import type { AiUsage, PlansResponse } from '@dakly/contracts/billing';

import { apiRequest } from '@/lib/api-client';
import { useStoreRequest } from '@/lib/store-request';

export { usePlanOverview } from '@/lib/use-plan-overview';

export function usePlanCatalogue() {
  return useQuery({
    queryKey: ['billing', 'plans'] as const,
    queryFn: ({ signal }) => apiRequest<PlansResponse>('/plans', { signal }),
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
