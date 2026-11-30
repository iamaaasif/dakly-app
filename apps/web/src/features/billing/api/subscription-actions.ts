import { useMutation, useQueryClient } from '@tanstack/react-query';

import type { ChangePlanInput, PlanChangeResult } from '@dakly/contracts/billing';

import { useStoreRequest } from '@/lib/store-request';

type Action = { path: '/billing/plan-change' | '/billing/cancel' | '/billing/resume' };

export function useSubscriptionAction({ path }: Action) {
  const { request } = useStoreRequest();
  const client = useQueryClient();
  return useMutation({
    gcTime: 0,
    mutationFn: (body?: ChangePlanInput) =>
      request<PlanChangeResult | undefined>(path, { method: 'POST', body }),
    onSuccess: () => client.invalidateQueries({ queryKey: ['billing'] }),
  });
}
