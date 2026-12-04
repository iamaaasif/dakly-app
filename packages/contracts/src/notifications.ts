import { z } from 'zod';

import { bdMobileSchema } from './phone';
import { notificationCategories, notificationStatuses } from './platform';
import { notificationPreferencesSchema } from './stores';

export const notificationListQuerySchema = z.strictObject({
  cursor: z.uuid().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  category: z.enum(notificationCategories).optional(),
  status: z.enum(notificationStatuses).optional(),
});
export const snoozeNotificationSchema = z.strictObject({ until: z.iso.datetime() });
export const updateNotificationPreferencesSchema = notificationPreferencesSchema;
export const enableWhatsAppDigestSchema = z.strictObject({
  enabled: z.literal(true),
  phone: bdMobileSchema,
});
export const whatsappDigestConsentSchema = z.discriminatedUnion('enabled', [
  enableWhatsAppDigestSchema,
  z.strictObject({ enabled: z.literal(false) }),
]);
export type WhatsAppDigestConsent = z.infer<typeof whatsappDigestConsentSchema>;
export type WhatsAppDigestSettings = {
  enabled: boolean;
  maskedPhone: string | null;
  availability: 'available' | 'unconfigured' | 'unverified_phone';
};
export const registerPushSubscriptionSchema = z.strictObject({
  endpoint: z.url().max(2048),
  keys: z.strictObject({ p256dh: z.string().min(1).max(256), auth: z.string().min(1).max(64) }),
  userAgent: z.string().max(512).optional(),
});

export type NotificationCategory = (typeof notificationCategories)[number];
export type NotificationStatus = (typeof notificationStatuses)[number];
export type NotificationListQuery = z.infer<typeof notificationListQuerySchema>;
export type SnoozeNotificationInput = z.infer<typeof snoozeNotificationSchema>;
export type NotificationResponse = {
  id: string;
  type: string;
  category: NotificationCategory;
  priority: number;
  title: string;
  body: string | null;
  actionUrl: string | null;
  status: NotificationStatus;
  snoozedUntil: string | null;
  createdAt: string;
};
export type NotificationListResponse = { items: NotificationResponse[]; nextCursor: string | null };
export type RegisterPushSubscriptionInput = z.infer<typeof registerPushSubscriptionSchema>;
export type PushSubscriptionResponse = { id: string };
export type PushPublicKeyResponse = { publicKey: string | null };
