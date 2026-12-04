import type { NotificationCategory, NotificationStatus } from '@dakly/contracts/notifications';

export const notificationsKeys = {
  all: ['notifications'] as const,
  list: (tag: string | undefined, category?: NotificationCategory, status?: NotificationStatus) =>
    ['notifications', tag, 'list', category, status] as const,
  preferences: (tag: string | undefined) => ['notifications', tag, 'preferences'] as const,
  whatsappDigest: (tag: string | undefined) => ['notifications', tag, 'whatsapp-digest'] as const,
  unread: (tag: string | undefined) => ['notifications', tag, 'unread'] as const,
};
