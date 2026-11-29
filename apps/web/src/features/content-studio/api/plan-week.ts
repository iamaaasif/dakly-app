import { useMutation, useQueryClient } from '@tanstack/react-query';

import type { WeeklyPlan } from '@dakly/contracts/content-writing';

import { contentKeys } from './content-keys';
import { useStoreRequest } from '@/lib/store-request';

export function usePlanWeek() {
  const { request, contextTag } = useStoreRequest();
  const client = useQueryClient();
  return useMutation({
    gcTime: 0,
    mutationFn: () => request<WeeklyPlan>('/content-pieces/weekly-plan', { method: 'POST' }),
    // A plan uses a credit, so the meter reads them again.
    onSettled: () => client.invalidateQueries({ queryKey: contentKeys.credits(contextTag) }),
  });
}
