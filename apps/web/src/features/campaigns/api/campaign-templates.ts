import { useQuery } from '@tanstack/react-query';

import type { WhatsAppTemplate } from '@dakly/contracts/whatsapp-templates';

import { campaignKeys } from './campaigns-key';
import { useStoreRequest } from '@/lib/store-request';

// The templates a campaign can send, read through the campaigns permission.
export function useCampaignTemplates() {
  const { request, contextTag } = useStoreRequest();
  return useQuery({
    queryKey: campaignKeys.templates(contextTag),
    enabled: Boolean(contextTag),
    queryFn: ({ signal }) =>
      request<{ items: WhatsAppTemplate[] }>('/campaigns/whatsapp-templates', { signal }),
  });
}
