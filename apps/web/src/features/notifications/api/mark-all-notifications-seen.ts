import { useNotificationMutation } from '../hooks/use-notification-mutation';

export function useMarkAllNotificationsSeen() {
  return useNotificationMutation<void>((request) =>
    request<void>('/notifications/seen', { method: 'POST' }),
  );
}
