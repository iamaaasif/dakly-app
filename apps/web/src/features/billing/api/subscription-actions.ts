import { useMutation, useQueryClient } from '@tanstack/react-query';

import type { BillingCycle, PlanChangeResult } from '../billing-data';
import { useStoreRequest } from '@/lib/store-request';

type Action = { path: '/billing/plan-change' | '/billing/cancel' | '/billing/resume' };

export function useSubscriptionAction({ path }: Action) {
  const { request } = useStoreRequest();
  const client = useQueryClient();
  return useMutation({
    gcTime: 0,
    mutationFn: (body?: { planCode: string; billingCycle?: BillingCycle }) =>
      request<PlanChangeResult | undefined>(path, { method: 'POST', body }),
    onSuccess: () => client.invalidateQueries({ queryKey: ['billing'] }),
  });
}
