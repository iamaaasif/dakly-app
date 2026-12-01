import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';

import type { CampaignResponse } from '@dakly/contracts/campaigns';

import { campaignKeys } from './campaigns-key';
import { useStoreRequest } from '@/lib/store-request';

export function useApproveCampaign() {
  const { request, contextTag } = useStoreRequest();
  const client = useQueryClient();
  const router = useRouter();
  return useMutation({
    mutationFn: (campaignId: string) =>
      request<CampaignResponse>(`/campaigns/${campaignId}/approve`, { method: 'POST' }),
    // The builder closes with the draft, so the hook moves on to the confirmation screen.
    onSuccess: (approving) => {
      client.setQueryData(campaignKeys.detail(contextTag, approving.id), approving);
      router.push(`/campaigns/${approving.id}/approved`);
      return client.invalidateQueries({ queryKey: campaignKeys.list(contextTag) });
    },
  });
}
