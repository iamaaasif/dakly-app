import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import type {
  WebsiteChannel,
  WebsiteChannelSettings,
  WebsiteChannelWithKey,
} from '@dakly/contracts/website-channel';

import { integrationsKeys } from './integrations-keys';
import { useStoreRequest } from '@/lib/store-request';

export function useWebsiteChannel() {
  const { request, contextTag } = useStoreRequest();
  return useQuery<{ channel: WebsiteChannel | null }>({
    queryKey: integrationsKeys.website(contextTag),
    enabled: Boolean(contextTag),
    // Until the code is seen on a page, look again every few seconds so the install screen turns
    // green soon after the shop pastes it.
    refetchInterval: (query) =>
      query.state.data?.channel && !query.state.data.channel.widgetSeenAt ? 10_000 : false,
    queryFn: ({ signal }) =>
      request<{ channel: WebsiteChannel | null }>('/website-channel', { signal }),
  });
}

// The site key comes back once, in the answer to these calls. The caller shows it from there.
export function useEnableWebsiteChannel() {
  const { request } = useStoreRequest();
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: WebsiteChannelSettings) =>
      request<WebsiteChannelWithKey>('/website-channel', { method: 'POST', body }),
    onSuccess: () => client.invalidateQueries({ queryKey: integrationsKeys.all }),
  });
}

export function useUpdateWebsiteChannel() {
  const { request } = useStoreRequest();
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: WebsiteChannelSettings) =>
      request<WebsiteChannel>('/website-channel', { method: 'PATCH', body }),
    onSuccess: () => client.invalidateQueries({ queryKey: integrationsKeys.all }),
  });
}

export function useRotateWebsiteKey() {
  const { request } = useStoreRequest();
  const client = useQueryClient();
  return useMutation({
    mutationFn: () =>
      request<WebsiteChannelWithKey>('/website-channel/rotate-key', { method: 'POST' }),
    onSuccess: () => client.invalidateQueries({ queryKey: integrationsKeys.all }),
  });
}
