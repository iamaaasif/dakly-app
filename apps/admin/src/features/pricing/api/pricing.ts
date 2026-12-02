import { useQuery } from '@tanstack/react-query';

import type { AdminPricing } from '@dakly/contracts/admin-pricing';

import { adminApi } from '@/lib/api-client';

export const usePricing = () =>
  useQuery({ queryKey: ['admin-pricing'], queryFn: () => adminApi<AdminPricing>('pricing') });
