import type { ErrorCatalog } from '../platform/errors/app-error';

export const WEBSITE_CHANNEL_ERRORS = {
  WEBSITE_CHANNEL_EXISTS: { status: 409, message: 'This shop already has a website chat' },
  WEBSITE_CHANNEL_NOT_FOUND: { status: 404, message: 'Website chat is not set up' },
  WEBSITE_CHANNEL_ROLE_REQUIRED: {
    status: 403,
    message: 'Only an Owner or Admin can change the website chat',
  },
} as const satisfies ErrorCatalog;
