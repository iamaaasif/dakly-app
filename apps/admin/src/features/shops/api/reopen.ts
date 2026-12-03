import { useMutation, useQueryClient } from '@tanstack/react-query';

import type { ReopenStoreInput } from '@dakly/contracts/admin-shops';
import type { StoreClosureResponse } from '@dakly/contracts/stores';

import { adminApi } from '@/lib/api-client';
import { shopsKeys } from '@/lib/shops-keys';

export function useReopenStore(storeId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: ReopenStoreInput) =>
      adminApi<StoreClosureResponse>(`stores/${storeId}/reopen`, input),
    onSuccess: () => client.invalidateQueries({ queryKey: shopsKeys.detail(storeId) }),
  });
}
