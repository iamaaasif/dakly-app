import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import type { NotificationPreferences } from '@dakly/contracts/stores';

import { notificationsKeys } from './notifications-keys';
import { useStoreRequest } from '@/lib/store-request';

export function useNotificationPreferences() {
  const { request, contextTag } = useStoreRequest();
  return useQuery({
    queryKey: notificationsKeys.preferences(contextTag),
    queryFn: ({ signal }) =>
      request<NotificationPreferences>('/notifications/preferences', { signal }),
    enabled: Boolean(contextTag),
  });
}

export function useSaveNotificationPreferences() {
  const { request, contextTag } = useStoreRequest();
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: NotificationPreferences) =>
      request<NotificationPreferences>('/notifications/preferences', { method: 'PUT', body }),
    onSuccess: (saved) => client.setQueryData(notificationsKeys.preferences(contextTag), saved),
  });
}
