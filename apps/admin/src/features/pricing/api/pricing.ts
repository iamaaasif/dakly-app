import { useQuery } from '@tanstack/react-query';

import type { AdminPricing } from '@dakly/contracts/admin-pricing';

import { adminApi } from '@/lib/api-client';

export const pricingKey = ['admin-pricing'] as const;

export const usePricing = () =>
  useQuery({ queryKey: pricingKey, queryFn: () => adminApi<AdminPricing>('pricing') });
