import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import type { AutomationReviewList, AutomationReviewResult } from '@dakly/contracts/automations';

import { automationKeys } from './automations';
import { useStoreRequest } from '@/lib/store-request';

export function useReviewList(id: string) {
  const { request, contextTag } = useStoreRequest();
  return useQuery({
    queryKey: [...automationKeys.all(contextTag), id, 'review'],
    queryFn: ({ signal }) => request<AutomationReviewList>(`/automations/${id}/review`, { signal }),
    enabled: Boolean(contextTag),
  });
}

// Leaving runIds out acts on every held message.
export function useReviewAction(id: string) {
  const { request, contextTag } = useStoreRequest();
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ action, runIds }: { action: 'send' | 'cancel'; runIds?: string[] }) =>
      request<AutomationReviewResult>(`/automations/${id}/review/${action}`, {
        method: 'POST',
        body: runIds ? { runIds } : {},
      }),
    onSuccess: () => client.invalidateQueries({ queryKey: automationKeys.all(contextTag) }),
  });
}
