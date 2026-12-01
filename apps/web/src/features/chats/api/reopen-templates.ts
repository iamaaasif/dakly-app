import { useQuery } from '@tanstack/react-query';

import type { WhatsAppTemplate } from '@dakly/contracts/whatsapp-templates';

import { chatsKeys } from './chats-keys';
import { useStoreRequest } from '@/lib/store-request';

// The approved utility templates that can restart a WhatsApp chat after 24 hours.
export function useReopenTemplates() {
  const { request, contextTag } = useStoreRequest();
  return useQuery({
    queryKey: chatsKeys.reopenTemplates(contextTag),
    enabled: Boolean(contextTag),
    queryFn: ({ signal }) =>
      request<{ items: WhatsAppTemplate[] }>('/conversations/reopen-templates', { signal }),
  });
}
