import type { ErrorCatalog } from '../platform/errors/app-error';

export const WEBSITE_CHAT_ERRORS = {
  WEBSITE_CHAT_NOT_FOUND: { status: 404, message: 'Website chat not found' },
  WEBSITE_CHAT_ORIGIN_NOT_ALLOWED: {
    status: 403,
    message: 'This website is not allowed to use this chat',
  },
  WEBSITE_CHAT_TOKEN_INVALID: { status: 401, message: 'Start the chat again' },
  WEBSITE_CHAT_BOT_CHECK_FAILED: { status: 403, message: 'Please confirm you are not a robot' },
  WEBSITE_CHAT_RATE_LIMITED: { status: 429, message: 'Too many requests. Try again later' },
} as const satisfies ErrorCatalog;
