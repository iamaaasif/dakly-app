import {
  infiniteQueryOptions,
  keepPreviousData,
  queryOptions,
  useInfiniteQuery,
  useQuery,
} from '@tanstack/react-query';

import type {
  ConversationAssigneeResponse,
  ConversationCountsResponse,
  ConversationListQuery,
  ConversationResponse,
} from '@dakly/contracts/chats';

import { chatsKeys } from './chats-keys';
import { type StoreRequest, useStoreRequest } from '@/lib/store-request';

type ConversationPage = { items: ConversationResponse[]; nextCursor: string | null };

export function conversationsQuery(
  request: StoreRequest,
  contextTag: string | undefined,
  filters: Partial<ConversationListQuery>,
) {
  return infiniteQueryOptions({
    queryKey: chatsKeys.list(contextTag, filters),
    queryFn: ({ signal, pageParam }) => {
      const params = new URLSearchParams({ limit: '30' });
      for (const [name, value] of Object.entries({ ...filters, cursor: pageParam }))
        if (value !== undefined) params.set(name, String(value));
      return request<ConversationPage>(`/conversations?${params}`, { signal });
    },
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (page) => page.nextCursor ?? undefined,
    retry: false,
  });
}

export function useConversations(filters: Partial<ConversationListQuery>) {
  const { request, contextTag } = useStoreRequest();
  return useInfiniteQuery({
    ...conversationsQuery(request, contextTag, filters),
    enabled: Boolean(contextTag),
    placeholderData: keepPreviousData,
  });
}

export function conversationCountsQuery(request: StoreRequest, contextTag: string | undefined) {
  return queryOptions({
    queryKey: chatsKeys.counts(contextTag),
    queryFn: ({ signal }) =>
      request<ConversationCountsResponse>('/conversations/counts', { signal }),
    retry: false,
  });
}

export function useConversationCounts(enabled = true) {
  const { request, contextTag } = useStoreRequest();
  return useQuery({
    ...conversationCountsQuery(request, contextTag),
    enabled: Boolean(contextTag && enabled),
  });
}

export function useConversationLabels() {
  const { request, contextTag } = useStoreRequest();
  return useQuery({
    queryKey: chatsKeys.labels(contextTag),
    queryFn: ({ signal }) => request<string[]>('/conversations/labels', { signal }),
    enabled: Boolean(contextTag),
    staleTime: 60_000,
    retry: false,
  });
}

export function useConversationAssignees() {
  const { request, contextTag } = useStoreRequest();
  return useQuery({
    queryKey: chatsKeys.assignees(contextTag),
    queryFn: ({ signal }) =>
      request<ConversationAssigneeResponse[]>('/conversations/assignees', { signal }),
    enabled: Boolean(contextTag),
    staleTime: 60_000,
    retry: false,
  });
}
