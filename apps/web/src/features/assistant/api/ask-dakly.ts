import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';

import type {
  AskDaklyConversationAnswer,
  AskDaklyRequest,
  AssistantHistoryPage,
  AssistantSavedMessage,
  AssistantThread,
} from '@dakly/contracts/assistant';

import { useStoreRequest } from '@/lib/store-request';

export function useAskDakly() {
  const { request, contextTag } = useStoreRequest();
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: AskDaklyRequest) =>
      request<AskDaklyConversationAnswer>('/assistant/messages', { method: 'POST', body }),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: ['assistant-history', contextTag] });
    },
  });
}

const withCursor = (path: string, cursor: string | null) =>
  cursor ? `${path}?cursor=${encodeURIComponent(cursor)}` : path;

export function useAssistantThreads() {
  const { request, contextTag } = useStoreRequest();
  return useInfiniteQuery({
    queryKey: ['assistant-history', contextTag, 'threads'],
    queryFn: ({ pageParam, signal }) =>
      request<AssistantHistoryPage<AssistantThread>>(withCursor('/assistant/threads', pageParam), {
        signal,
      }),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.nextCursor,
    enabled: Boolean(contextTag),
  });
}

export function useAssistantMessages(threadId: string | null) {
  const { request, contextTag } = useStoreRequest();
  return useInfiniteQuery({
    queryKey: ['assistant-history', contextTag, 'messages', threadId],
    queryFn: ({ pageParam, signal }) =>
      request<AssistantHistoryPage<AssistantSavedMessage>>(
        withCursor(`/assistant/threads/${threadId}`, pageParam),
        { signal },
      ),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.nextCursor,
    enabled: Boolean(contextTag && threadId),
  });
}
