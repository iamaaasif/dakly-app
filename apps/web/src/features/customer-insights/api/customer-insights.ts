import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import type { customerInsightSources } from '@dakly/contracts/contacts';
import type { CustomerInsightsResponse } from '@dakly/contracts/customer-insights';

import { useStoreRequest } from '@/lib/store-request';

type Source = (typeof customerInsightSources)[number];
const insightsKey = (tag: string | undefined, source: Source) =>
  ['customer-insights', tag, source] as const;

export function useCustomerInsights(source: Source) {
  const { request, contextTag } = useStoreRequest();
  return useQuery({
    queryKey: insightsKey(contextTag, source),
    queryFn: ({ signal }) =>
      request<CustomerInsightsResponse>(`/customer-insights?source=${source}`, { signal }),
    enabled: Boolean(contextTag),
  });
}

// "Not useful": the card leaves the page at once and stays hidden after the next nightly build.
export function useHideInsight(source: Source) {
  const { request, contextTag } = useStoreRequest();
  const client = useQueryClient();
  return useMutation({
    mutationFn: (insightId: string) =>
      request<void>(`/customer-insights/${insightId}/hide`, { method: 'POST' }),
    onSuccess: (_result, insightId) => {
      client.setQueryData<CustomerInsightsResponse>(
        insightsKey(contextTag, source),
        (data) => data && { ...data, insights: data.insights.filter(({ id }) => id !== insightId) },
      );
    },
  });
}
