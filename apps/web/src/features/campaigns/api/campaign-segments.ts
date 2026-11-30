import { keepPreviousData, useQuery } from '@tanstack/react-query';

import type { SegmentListResponse } from '@dakly/contracts/segments';

import { campaignKeys } from './campaigns-key';
import { useStoreRequest } from '@/lib/store-request';

// The audience step lists the first 50 segments, as the Segments screen does, plus the one-off
// audiences the draft already has, which the list otherwise leaves out.
export function useCampaignSegments(chosenIds: string[], search = '') {
  const { request, contextTag } = useStoreRequest();
  const include = chosenIds.join(',');
  const query = new URLSearchParams({ limit: '50' });
  if (include) query.set('include', include);
  if (search) query.set('search', search);
  return useQuery({
    queryKey: [...campaignKeys.segments(contextTag), include, search],
    enabled: Boolean(contextTag),
    // The rows stay up while a new search loads.
    placeholderData: keepPreviousData,
    queryFn: ({ signal }) => request<SegmentListResponse>(`/segments?${query}`, { signal }),
  });
}
