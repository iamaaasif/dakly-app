import { keepPreviousData, useQuery } from '@tanstack/react-query';

import type { CampaignEstimateResponse } from '@dakly/contracts/campaigns';

import { campaignKeys } from './campaigns-key';
import { useStoreRequest } from '@/lib/store-request';

// The estimate reads the saved draft, so it refreshes after each save through the draft's
// updatedAt.
export function useCampaignEstimate(campaignId: string, savedAt: string) {
  const { request, contextTag } = useStoreRequest();
  return useQuery({
    queryKey: [...campaignKeys.estimate(contextTag, campaignId), savedAt],
    enabled: Boolean(contextTag),
    // The old counts stay up while a saved change is counted again.
    placeholderData: keepPreviousData,
    queryFn: ({ signal }) =>
      request<CampaignEstimateResponse>(`/campaigns/${campaignId}/estimate`, { signal }),
  });
}

// The audience step counts a pick that is not saved yet, so the numbers move as boxes are
// ticked. The pick is part of the key; a short wait in the caller keeps ticking from asking for
// every step.
export function useAudienceBreakdown(
  campaignId: string,
  pick: { includeSegmentIds: string[]; excludeSegmentIds: string[] },
) {
  const { request, contextTag } = useStoreRequest();
  const query = new URLSearchParams({
    includeSegmentIds: pick.includeSegmentIds.join(','),
    excludeSegmentIds: pick.excludeSegmentIds.join(','),
  });
  return useQuery({
    queryKey: [...campaignKeys.estimate(contextTag, campaignId), query.toString()],
    enabled: Boolean(contextTag) && pick.includeSegmentIds.length > 0,
    placeholderData: keepPreviousData,
    queryFn: ({ signal }) =>
      request<CampaignEstimateResponse>(`/campaigns/${campaignId}/estimate?${query}`, { signal }),
  });
}
