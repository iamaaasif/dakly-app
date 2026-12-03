import { useQuery } from '@tanstack/react-query';

import type { AdminShopDetail, AdminShopListResponse } from '@dakly/contracts/admin-shops';

import { adminApi } from '@/lib/api-client';
import { shopsKeys } from '@/lib/shops-keys';

export function useShops(query: string, canReviewAbuse: boolean) {
  return useQuery({
    queryKey: [...shopsKeys.list(query), canReviewAbuse],
    queryFn: () => adminApi<AdminShopListResponse>(`stores?${query}`),
  });
}

export function useShop(storeId: string, canReviewAbuse: boolean) {
  return useQuery({
    queryKey: [...shopsKeys.detail(storeId), canReviewAbuse],
    queryFn: () => adminApi<AdminShopDetail>(`stores/${storeId}`),
  });
}
