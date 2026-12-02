import { useMutation, useQuery } from '@tanstack/react-query';

import type { WhatsAppSignupConfiguration, WhatsAppSignupInput } from '@dakly/contracts/channels';

import { integrationsKeys } from './integrations-keys';
import { useStoreRequest } from '@/lib/store-request';

export function useWhatsAppSignupConfiguration() {
  const { request, contextTag } = useStoreRequest();
  return useQuery({
    queryKey: integrationsKeys.whatsappSignup(contextTag),
    enabled: Boolean(contextTag),
    staleTime: Infinity,
    queryFn: ({ signal }) =>
      request<WhatsAppSignupConfiguration>('/channel-connections/meta/whatsapp/configuration', {
        signal,
      }),
  });
}

export function useConnectWhatsApp() {
  const { request } = useStoreRequest();
  return useMutation({
    mutationFn: (body: WhatsAppSignupInput) =>
      request<{ id: string }>('/channel-connections/meta/whatsapp', { method: 'POST', body }),
  });
}
