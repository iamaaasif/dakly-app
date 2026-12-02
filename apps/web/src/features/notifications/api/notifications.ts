import { useInfiniteQuery } from '@tanstack/react-query';

import type {
  NotificationCategory,
  NotificationListResponse,
  NotificationStatus,
} from '@dakly/contracts/notifications';

import { notificationsKeys } from './notifications-keys';
import { useStoreRequest } from '@/lib/store-request';

export function useNotifications(category?: NotificationCategory, status?: NotificationStatus) {
  const { request, contextTag } = useStoreRequest();
  return useInfiniteQuery({
    queryKey: notificationsKeys.list(contextTag, category, status),
    initialPageParam: '',
    queryFn: ({ pageParam, signal }) => {
      const query = new URLSearchParams({ limit: '50' });
      if (category) query.set('category', category);
      if (status) query.set('status', status);
      if (pageParam) query.set('cursor', pageParam);
      return request<NotificationListResponse>(`/notifications?${query}`, { signal });
    },
    getNextPageParam: (page) => page.nextCursor ?? undefined,
    enabled: Boolean(contextTag),
  });
}
