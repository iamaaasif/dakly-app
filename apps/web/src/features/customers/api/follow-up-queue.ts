import { useQuery } from '@tanstack/react-query';

import type {
  FollowUpQueuePage,
  FollowUpQueueQuery,
} from '@dakly/contracts/customer-follow-up-queue';

import { useStoreRequest } from '@/lib/store-request';

export function useFollowUpQueue(query: FollowUpQueueQuery) {
  const { request, contextTag } = useStoreRequest();
  const params = new URLSearchParams({ bucket: query.bucket });
  if (query.cursor) params.set('cursor', query.cursor);
  return useQuery({
    queryKey: ['customers', contextTag, 'follow-up-queue', query],
    enabled: Boolean(contextTag),
    queryFn: ({ signal }) =>
      request<FollowUpQueuePage>(`/contacts/follow-ups?${params}`, { signal }),
  });
}
