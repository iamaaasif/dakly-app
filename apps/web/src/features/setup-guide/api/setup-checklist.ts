import { queryOptions, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import type { SetupChecklistResponse } from '@dakly/contracts/setup-checklist';

import { type StoreRequest, useStoreRequest } from '@/lib/store-request';

const setupKeys = { all: ['setup-checklist'] as const };

export function setupChecklistQuery(request: StoreRequest, contextTag: string | undefined) {
  return queryOptions({
    queryKey: [...setupKeys.all, contextTag],
    queryFn: ({ signal }) => request<SetupChecklistResponse>('/setup-checklist', { signal }),
    // Refetch on mount so the guide ticks a step the shop saved on another page. A few seconds of
    // freshness keeps the page from asking again right after the server already did.
    staleTime: 5_000,
  });
}

export function useSetupChecklist(hasStore: boolean) {
  const { request, contextTag } = useStoreRequest();
  return useQuery({
    ...setupChecklistQuery(request, contextTag),
    enabled: Boolean(contextTag && hasStore),
  });
}

export function useHideSetupChecklist() {
  const { request } = useStoreRequest();
  const client = useQueryClient();
  return useMutation({
    mutationFn: () =>
      request<SetupChecklistResponse>('/setup-checklist', {
        method: 'PATCH',
        body: { hidden: true },
      }),
    onSuccess: () => client.invalidateQueries({ queryKey: setupKeys.all }),
  });
}
