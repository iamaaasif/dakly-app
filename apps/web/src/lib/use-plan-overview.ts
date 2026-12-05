import { useQuery } from '@tanstack/react-query';

import type { PlanOverview } from '@dakly/contracts/billing';

import { useStoreRequest } from './store-request';

export function usePlanOverview() {
  const { request, contextTag } = useStoreRequest();
  return useQuery({
    queryKey: ['billing', contextTag, 'overview'] as const,
    queryFn: ({ signal }) => request<PlanOverview>('/billing/overview', { signal }),
    enabled: Boolean(contextTag),
    retry: false,
  });
}
