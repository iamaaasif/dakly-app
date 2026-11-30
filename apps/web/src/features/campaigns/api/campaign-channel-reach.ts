import { useQuery } from '@tanstack/react-query';

import type { CampaignChannelReachResponse } from '@dakly/contracts/campaigns';

import { campaignKeys } from './campaigns-key';
import { useStoreRequest } from '@/lib/store-request';

export function useChannelReach() {
  const { request, contextTag } = useStoreRequest();
  return useQuery({
    queryKey: campaignKeys.channelReach(contextTag),
    enabled: Boolean(contextTag),
    queryFn: ({ signal }) =>
      request<CampaignChannelReachResponse>('/campaigns/channel-reach', { signal }),
  });
}
