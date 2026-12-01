import { useMutation, useQueryClient } from '@tanstack/react-query';

import { campaignKeys } from './campaigns-key';
import { useStoreRequest } from '@/lib/store-request';

export type CampaignRowAction = 'pause' | 'resume' | 'cancel' | 'delete';

// Each action changes one campaign, so the list and its tab counts are read again.
export function useCampaignRowAction(campaignId: string) {
  const { request, contextTag } = useStoreRequest();
  const client = useQueryClient();
  return useMutation({
    mutationFn: (action: CampaignRowAction) =>
      action === 'delete'
        ? request<unknown>(`/campaigns/${campaignId}`, { method: 'DELETE' })
        : request<unknown>(`/campaigns/${campaignId}/${action}`, { method: 'POST' }),
    onSuccess: () => client.invalidateQueries({ queryKey: campaignKeys.list(contextTag) }),
  });
}
