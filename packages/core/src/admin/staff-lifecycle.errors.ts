import { AppError } from '../platform/errors/app-error';

const errors = {
  STAFF_ACCOUNT_NOT_FOUND: { status: 404, message: 'Staff account not found' },
  STAFF_LAST_SUPER_ADMIN: {
    status: 409,
    message: 'At least one enrolled super admin must remain active',
  },
  STAFF_ACCOUNT_CHANGED: { status: 409, message: 'Staff account changed. Refresh and try again' },
  STAFF_ACCOUNT_ACCESS_CHANGED: {
    status: 403,
    message: 'An active super admin session is required',
  },
} as const;

export const staffLifecycleError = (code: keyof typeof errors) => new AppError(code, errors[code]);
