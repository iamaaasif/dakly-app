import { useQuery } from '@tanstack/react-query';

import type { WhatsAppTemplate } from '@dakly/contracts/whatsapp-templates';

import { campaignKeys } from './campaigns-key';
import { useStoreRequest } from '@/lib/store-request';

// The shop's templates, read on their own key so the Templates screen's cache is left alone.
export function useCampaignTemplates() {
  const { request, contextTag } = useStoreRequest();
  return useQuery({
    queryKey: campaignKeys.templates(contextTag),
    enabled: Boolean(contextTag),
    queryFn: ({ signal }) =>
      request<{ items: WhatsAppTemplate[] }>('/whatsapp-templates', { signal }),
  });
}
