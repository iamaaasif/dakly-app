import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import type {
  ChangeKillSwitchInput,
  KillSwitchChangeResponse,
  KillSwitchFeature,
  KillSwitchListResponse,
} from '@dakly/contracts/kill-switches';
import { ApiError } from '@dakly/ui/api-client';

import { adminApi, adminPut } from './api-client';

export const switchesKey = ['kill-switches'] as const;

export const useKillSwitches = () =>
  useQuery({
    queryKey: switchesKey,
    queryFn: () => adminApi<KillSwitchListResponse>('kill-switches'),
  });

export function useChangeKillSwitch() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: {
      feature: KillSwitchFeature;
      storeId: string | null;
      change: ChangeKillSwitchInput;
    }) =>
      adminPut<KillSwitchChangeResponse>(
        input.storeId
          ? `stores/${input.storeId}/kill-switches/${input.feature}`
          : `kill-switches/${input.feature}`,
        input.change,
      ),
    onSettled: async (_result, error) => {
      if (error && !(error instanceof ApiError && error.status === 409)) return;
      await client.invalidateQueries({ queryKey: switchesKey });
    },
  });
}
