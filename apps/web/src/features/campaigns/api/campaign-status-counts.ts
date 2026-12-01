import { useQuery } from '@tanstack/react-query';

import type { CampaignChannel, CampaignStatusCountsResponse } from '@dakly/contracts/campaigns';

import { campaignKeys } from './campaigns-key';
import { useSessionContext } from '@/lib/session-context';
import { useStoreRequest } from '@/lib/store-request';

type Narrowing = { search?: string; channel?: CampaignChannel };

export function useCampaignStatusCounts({ search, channel }: Narrowing) {
  const { contextTag, request } = useStoreRequest();
  const { data } = useSessionContext();
  const params = new URLSearchParams();
  if (search) params.set('search', search);
  if (channel) params.set('channel', channel);
  const path = params.size ? `/campaigns/status-counts?${params}` : '/campaigns/status-counts';
  return useQuery({
    // Under the list key, so a change to any campaign refreshes the tab counts too.
    queryKey: [...campaignKeys.list(contextTag), 'status-counts', path],
    queryFn: ({ signal }) => request<CampaignStatusCountsResponse>(path, { signal }),
    enabled: Boolean(contextTag && data?.currentStore?.canViewCampaigns),
  });
}
