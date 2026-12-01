import { useQuery } from '@tanstack/react-query';

import type { WhatsAppTemplate } from '@dakly/contracts/whatsapp-templates';

import { useStoreRequest } from '@/lib/store-request';

// Shares the template screen's cache key, so a sync there refreshes the step panel too.
export function useSendTemplates() {
  const { request, contextTag } = useStoreRequest();
  return useQuery({
    queryKey: ['whatsapp-templates', contextTag],
    enabled: Boolean(contextTag),
    queryFn: ({ signal }) =>
      request<{ items: WhatsAppTemplate[] }>('/whatsapp-templates', { signal }),
  });
}
