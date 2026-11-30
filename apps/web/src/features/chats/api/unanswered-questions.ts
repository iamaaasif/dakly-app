import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import type { UnansweredQuestionListResponse } from '@dakly/contracts/ai-unanswered-questions';
import type { KnowledgeItemResponse } from '@dakly/contracts/knowledge';

import { aiAgentKeys } from './ai-agent-keys';
import { keywordsOrSuggested } from './knowledge-items';
import { useStoreRequest } from '@/lib/store-request';

export function useUnansweredQuestions() {
  const { request, contextTag } = useStoreRequest();
  return useQuery({
    queryKey: aiAgentKeys.unanswered(contextTag),
    enabled: Boolean(contextTag),
    retry: false,
    queryFn: ({ signal }) =>
      request<UnansweredQuestionListResponse>('/ai-unanswered-questions', { signal }),
  });
}

function useRefreshUnanswered() {
  const { contextTag } = useStoreRequest();
  const client = useQueryClient();
  return () =>
    Promise.all([
      client.invalidateQueries({ queryKey: aiAgentKeys.unanswered(contextTag) }),
      client.invalidateQueries({ queryKey: aiAgentKeys.knowledge(contextTag) }),
    ]);
}

export function useAnswerUnansweredQuestion() {
  const { request } = useStoreRequest();
  const refresh = useRefreshUnanswered();
  return useMutation({
    mutationFn: async (input: {
      id: string;
      question: string;
      answer: string;
      keywords: string[];
    }) => {
      const { id, ...fields } = input;
      const keywords = await keywordsOrSuggested(request, fields);
      return request<KnowledgeItemResponse>(`/ai-unanswered-questions/${id}/answer`, {
        method: 'POST',
        body: { answer: fields.answer, keywords },
      });
    },
    onSuccess: refresh,
  });
}

export function useDismissUnansweredQuestion() {
  const { request } = useStoreRequest();
  const refresh = useRefreshUnanswered();
  return useMutation({
    mutationFn: (id: string) =>
      request<void>(`/ai-unanswered-questions/${id}/dismiss`, { method: 'POST' }),
    onSuccess: refresh,
  });
}
