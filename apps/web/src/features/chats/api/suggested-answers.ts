import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import type {
  AnswerSuggestionsResponse,
  ApproveAnswerSuggestionInput,
} from '@dakly/contracts/ai-answer-suggestions';

import { aiAgentKeys } from './ai-agent-keys';
import { useStoreRequest } from '@/lib/store-request';

export function useSuggestedAnswers() {
  const { request, contextTag } = useStoreRequest();
  return useQuery({
    queryKey: aiAgentKeys.suggestedAnswers(contextTag),
    enabled: Boolean(contextTag),
    retry: false,
    queryFn: ({ signal }) =>
      request<AnswerSuggestionsResponse>('/ai-agent/suggested-answers', { signal }),
  });
}

// An approved answer shows in Knowledge, so both lists refresh.
export function useApproveSuggestedAnswer() {
  const { request, contextTag } = useStoreRequest();
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...input }: ApproveAnswerSuggestionInput & { id: string }) =>
      request<void>(`/ai-agent/suggested-answers/${id}/approve`, { method: 'POST', body: input }),
    onSuccess: () =>
      Promise.all([
        client.invalidateQueries({ queryKey: aiAgentKeys.suggestedAnswers(contextTag) }),
        client.invalidateQueries({ queryKey: aiAgentKeys.knowledge(contextTag) }),
        client.invalidateQueries({ queryKey: aiAgentKeys.knowledgeSummary(contextTag) }),
      ]),
  });
}

export function useDismissSuggestedAnswer() {
  const { request, contextTag } = useStoreRequest();
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      request<void>(`/ai-agent/suggested-answers/${id}/dismiss`, { method: 'POST' }),
    onSuccess: () =>
      client.invalidateQueries({ queryKey: aiAgentKeys.suggestedAnswers(contextTag) }),
  });
}
