import { useMutation, useQueryClient } from '@tanstack/react-query';

import type {
  ChangeStoreSuspensionInput,
  StoreSuspensionResponse,
} from '@dakly/contracts/admin-shops';
import { ApiError } from '@dakly/ui/api-client';

import { adminApi } from '@/lib/api-client';
import { shopsKeys } from '@/lib/shops-keys';

export function useChangeStoreSuspension(storeId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({
      action,
      input,
    }: {
      action: 'suspend' | 'unsuspend';
      input: ChangeStoreSuspensionInput;
    }) => adminApi<StoreSuspensionResponse>(`stores/${storeId}/${action}`, input),
    onSettled: async (_result, error) => {
      if (error && !(error instanceof ApiError && error.status === 409)) return;
      await Promise.all([
        client.invalidateQueries({ queryKey: shopsKeys.detail(storeId) }),
        client.invalidateQueries({ queryKey: shopsKeys.lists }),
      ]);
    },
  });
}
