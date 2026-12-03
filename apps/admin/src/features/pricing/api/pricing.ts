import { useQuery } from '@tanstack/react-query';

import type { AdminPricing } from '@dakly/contracts/admin-pricing';

import { adminApi } from '@/lib/api-client';
import { pricingKey } from '@/lib/catalogue-query-keys';

export const usePricing = () =>
  useQuery({ queryKey: pricingKey, queryFn: () => adminApi<AdminPricing>('pricing') });
