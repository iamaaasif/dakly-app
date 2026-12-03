import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import type { SharedWeeklyPlan, WeeklyPlan } from '@dakly/contracts/content-writing';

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

export function useSharedPlan() {
  const { request, contextTag } = useStoreRequest();
  return useQuery({
    queryKey: contentKeys.sharedPlan(contextTag),
    queryFn: async () =>
      (await request<SharedWeeklyPlan>('/content-pieces/weekly-plan/shared')).plan,
  });
}

export function useApprovePlan() {
  const { request, contextTag } = useStoreRequest();
  const client = useQueryClient();
  return useMutation({
    mutationFn: (planId: string) =>
      request<WeeklyPlan>(`/content-pieces/weekly-plan/${planId}/approve`, { method: 'POST' }),
    onSuccess: (plan) => {
      client.setQueryData(contentKeys.sharedPlan(contextTag), plan);
      return client.invalidateQueries({ queryKey: contentKeys.sharedPlan(contextTag) });
    },
  });
}
