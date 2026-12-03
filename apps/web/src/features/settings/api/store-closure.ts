import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import type {
  CloseStoreInput,
  StoreAvailabilityResponse,
  StoreClosureResponse,
} from '@dakly/contracts/stores';

import { settingsKeys } from './settings-keys';
import { downloadExport } from '@/lib/download-export';
import { notifySessionChange } from '@/lib/notify-session-change';
import { useStoreRequest } from '@/lib/store-request';

const closureKey = (tag: string | undefined) => [...settingsKeys.all, 'closure', tag] as const;

export function useStoreClosure() {
  const { request, contextTag } = useStoreRequest();
  return useQuery({
    queryKey: closureKey(contextTag),
    enabled: Boolean(contextTag),
    retry: false,
    queryFn: ({ signal }) => request<StoreAvailabilityResponse>('/store/closure', { signal }),
  });
}

export function useCloseStore() {
  const { request } = useStoreRequest();
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: CloseStoreInput) =>
      request<StoreClosureResponse>('/store/closure', { method: 'POST', body }),
    onSuccess: async () => {
      notifySessionChange();
      await client.invalidateQueries({ queryKey: settingsKeys.all });
    },
  });
}

// The closing screen offers the customers and the order lines as spreadsheets before the shop
// leaves; both files come from the same export endpoints the list screens use.
export function useExportBeforeClosing() {
  const { contextTag } = useStoreRequest();
  return useMutation({
    mutationFn: (path: 'contacts' | 'orders') =>
      downloadExport(
        {
          path,
          fallbackName: `dakly-${path === 'contacts' ? 'customers' : 'orders'}.xlsx`,
          contextTag,
        },
        { format: 'xlsx' },
      ),
  });
}
