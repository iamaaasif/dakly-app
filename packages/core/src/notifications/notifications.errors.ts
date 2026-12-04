import { AppError, type ErrorCatalog } from '../platform/errors/app-error';

const NOTIFICATION_ERRORS = {
  WHATSAPP_DIGEST_UNAVAILABLE: {
    status: 409,
    message: 'WhatsApp digest delivery is not set up for this shop',
  },
  NOTIFICATION_NOT_FOUND: { status: 404, message: 'Notification not found' },
  NOTIFICATION_DONE: { status: 409, message: 'This notification is already done' },
  PUSH_SUBSCRIPTION_NOT_FOUND: { status: 404, message: 'Push subscription not found' },
  NOTIFICATION_PREFERENCES_NOT_FOUND: { status: 404, message: 'Membership not found' },
  WHATSAPP_DIGEST_OWNER_REQUIRED: {
    status: 403,
    message: 'Only the shop owner can manage the WhatsApp digest',
  },
  WHATSAPP_DIGEST_VERIFIED_PHONE_REQUIRED: {
    status: 409,
    message: 'Enter your verified account phone number',
  },
  SNOOZE_NOT_IN_FUTURE: { status: 400, message: 'Choose a snooze time in the future' },
} as const satisfies ErrorCatalog;

export function notificationError(code: keyof typeof NOTIFICATION_ERRORS): AppError {
  return new AppError(code, NOTIFICATION_ERRORS[code]);
}
