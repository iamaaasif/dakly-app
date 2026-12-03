import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';

import type {
  AdminPlan,
  AdminPlansResponse,
  CreatePlanInput,
  RetirePlanInput,
  UpdatePlanInput,
} from '@dakly/contracts/admin-plans';
import { ApiError } from '@dakly/ui/api-client';

import { pricingKey } from '@/features/pricing/api/pricing';
import { adminApi, adminPut } from '@/lib/api-client';

export const planKeys = { all: ['admin-plans'] as const };

export const usePlans = () =>
  useQuery({ queryKey: planKeys.all, queryFn: () => adminApi<AdminPlansResponse>('plans') });

export function useUpdatePlan(code: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (change: UpdatePlanInput) => adminPut<AdminPlan>(`plans/${code}`, change),
    onError: (error) => {
      if (error instanceof ApiError && error.code === 'PLAN_ALLOWANCE_CHANGED')
        return client.invalidateQueries({ queryKey: planKeys.all });
    },
    onSuccess: () => refreshPlanCatalogue(client),
  });
}

export function useCreatePlan() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (plan: CreatePlanInput) => adminApi<AdminPlan>('plans', plan),
    onSuccess: () => refreshPlanCatalogue(client),
  });
}

export function useRetirePlan(code: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (change: RetirePlanInput) => adminApi<AdminPlan>(`plans/${code}/retire`, change),
    onSuccess: () => refreshPlanCatalogue(client),
  });
}

function refreshPlanCatalogue(client: QueryClient) {
  return Promise.all([
    client.invalidateQueries({ queryKey: planKeys.all }),
    client.invalidateQueries({ queryKey: pricingKey }),
  ]);
}
