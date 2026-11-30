import type { ErrorCatalog } from '../platform/errors/app-error';

export const META_AUTHORIZATION_ERRORS = {
  META_LOGIN_ROLE_REQUIRED: {
    status: 403,
    message: 'Only an owner or admin can connect Meta accounts',
  },
  META_LOGIN_STATE_NOT_FOUND: { status: 404, message: 'Start the Meta login again' },
  META_SELECTION_IN_PROGRESS: {
    status: 409,
    message: 'This Meta selection is already being saved',
  },
  META_SELECTION_NOT_FOUND: { status: 404, message: 'Start the Meta login again' },
  META_ACCOUNT_UNAVAILABLE: { status: 400, message: 'Choose an account you can manage on Meta' },
  META_ACCOUNT_ALREADY_CONNECTED: {
    status: 409,
    message: 'A selected Meta account is already connected to another store',
  },
  WHATSAPP_SIGNUP_UNAVAILABLE: { status: 503, message: 'WhatsApp setup is unavailable' },
  WHATSAPP_SIGNUP_REJECTED: { status: 400, message: 'Meta rejected the WhatsApp setup' },
  WHATSAPP_NUMBER_UNAVAILABLE: {
    status: 400,
    message: 'That WhatsApp number is not on the business account you set up',
  },
  META_LOGIN_REJECTED: { status: 400, message: 'Meta login was rejected' },
  META_LOGIN_UNAVAILABLE: { status: 503, message: 'Meta login is unavailable' },
} as const satisfies ErrorCatalog;
