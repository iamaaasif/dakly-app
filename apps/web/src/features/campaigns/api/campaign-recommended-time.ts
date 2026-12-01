import { useQuery } from '@tanstack/react-query';

import type { CampaignChannel, CampaignRecommendedTimeResponse } from '@dakly/contracts/campaigns';

import { campaignKeys } from './campaigns-key';
import { useStoreRequest } from '@/lib/store-request';

export function useRecommendedTime(channel: Extract<CampaignChannel, 'sms' | 'messenger'>) {
  const { request, contextTag } = useStoreRequest();
  return useQuery({
    queryKey: campaignKeys.recommendedTime(contextTag, channel),
    enabled: Boolean(contextTag),
    // The suggestion comes from months of receipts, so a stale one is fine for the whole visit.
    staleTime: 5 * 60_000,
    queryFn: ({ signal }) =>
      request<CampaignRecommendedTimeResponse>(`/campaigns/recommended-time?channel=${channel}`, {
        signal,
      }),
  });
}
