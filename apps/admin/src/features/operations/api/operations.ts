import { useQuery } from '@tanstack/react-query';

import type { AiCostResponse, ProviderHealthResponse } from '@dakly/contracts/ops-reports';

import { adminApi } from '@/lib/api-client';

const keys = {
  health: ['provider-health'] as const,
  cost: (day: string) => ['ai-cost', day] as const,
};

export const useProviderHealth = () =>
  useQuery({
    queryKey: keys.health,
    queryFn: () => adminApi<ProviderHealthResponse>('provider-health'),
  });

export const useAiCost = (day: string) =>
  useQuery({
    queryKey: keys.cost(day),
    queryFn: () => adminApi<AiCostResponse>(`ai-cost${day ? `?day=${day}` : ''}`),
  });
