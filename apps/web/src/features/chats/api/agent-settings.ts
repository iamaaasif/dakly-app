import { queryOptions, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import type {
  AgentSettingsResponse,
  AgentUsageResponse,
  SaveAgentSettingsInput,
} from '@dakly/contracts/ai-agent-settings';

import { aiAgentKeys } from './ai-agent-keys';
import { type StoreRequest, useStoreRequest } from '@/lib/store-request';

export function agentSettingsQuery(request: StoreRequest, contextTag: string | undefined) {
  return queryOptions({
    queryKey: aiAgentKeys.settings(contextTag),
    retry: false,
    queryFn: ({ signal }) => request<AgentSettingsResponse>('/ai-agent/settings', { signal }),
  });
}

export function useAgentSettings() {
  const { request, contextTag } = useStoreRequest();
  return useQuery({ ...agentSettingsQuery(request, contextTag), enabled: Boolean(contextTag) });
}

export function useSaveAgentSettings() {
  const { request, contextTag } = useStoreRequest();
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: SaveAgentSettingsInput) =>
      request<AgentSettingsResponse>('/ai-agent/settings', { method: 'PUT', body }),
    onSuccess: (saved) => client.setQueryData(aiAgentKeys.settings(contextTag), saved),
  });
}

export function agentUsageQuery(request: StoreRequest, contextTag: string | undefined) {
  return queryOptions({
    queryKey: aiAgentKeys.usage(contextTag),
    retry: false,
    queryFn: ({ signal }) => request<AgentUsageResponse>('/ai-agent/settings/usage', { signal }),
  });
}

export function useAgentUsage() {
  const { request, contextTag } = useStoreRequest();
  return useQuery({ ...agentUsageQuery(request, contextTag), enabled: Boolean(contextTag) });
}
