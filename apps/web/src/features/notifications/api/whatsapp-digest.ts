import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import type { WhatsAppDigestConsent, WhatsAppDigestSettings } from '@dakly/contracts/notifications';

import { notificationsKeys } from './notifications-keys';
import { useStoreRequest } from '@/lib/store-request';

const path = '/notifications/whatsapp-digest';

export function useWhatsAppDigestSettings() {
  const { request, contextTag } = useStoreRequest();
  return useQuery({
    queryKey: notificationsKeys.whatsappDigest(contextTag),
    queryFn: ({ signal }) => request<WhatsAppDigestSettings>(path, { signal }),
    enabled: Boolean(contextTag),
  });
}

export function useSaveWhatsAppDigestSettings() {
  const { request, contextTag } = useStoreRequest();
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: WhatsAppDigestConsent) =>
      request<WhatsAppDigestSettings>(path, { method: 'PUT', body }),
    onSuccess: (settings) =>
      client.setQueryData(notificationsKeys.whatsappDigest(contextTag), settings),
  });
}
