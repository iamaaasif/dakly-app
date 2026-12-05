import { queryOptions, useQuery } from '@tanstack/react-query';

import type { DueSummaryResponse } from '@dakly/contracts/due-book';

import { dueBookKeys } from './due-book-keys';
import { type StoreRequest, useStoreRequest } from '@/lib/store-request';

export function dueSummaryQuery(request: StoreRequest, contextTag: string | undefined) {
  return queryOptions({
    queryKey: dueBookKeys.summary(contextTag),
    queryFn: ({ signal }) => request<DueSummaryResponse>('/due-book/summary', { signal }),
    retry: false,
  });
}

export function useDueSummary(enabled = true) {
  const { request, contextTag } = useStoreRequest();
  return useQuery({
    ...dueSummaryQuery(request, contextTag),
    enabled: Boolean(contextTag && enabled),
  });
}
