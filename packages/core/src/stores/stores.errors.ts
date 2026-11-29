import { AppError, type ErrorCatalog } from '../platform/errors/app-error';

const STORE_ERRORS = {
  STORE_EXTENSIONS_DENIED: {
    status: 403,
    message: 'Only the Owner or an Admin can change extensions',
  },
  STORE_SETUP_DENIED: {
    status: 403,
    message: 'Only the Owner or an Admin can change the setup guide',
  },
  STORE_APPROVAL_SETTING_DENIED: {
    status: 403,
    message: 'Only the Owner or an Admin can change who approves sends',
  },
  STORE_ATTRIBUTION_SETTING_DENIED: {
    status: 403,
    message: 'Only the Owner can change the attribution window',
  },
  STORE_CLOSE_DENIED: { status: 403, message: 'Only the Owner can close the business' },
  STORE_CLOSE_NAME_MISMATCH: {
    status: 422,
    message: 'The name you typed does not match the store name',
  },
  STORE_CLOSE_NOT_ALLOWED: { status: 409, message: 'This store cannot be closed right now' },
  STORE_REOPEN_NOT_ALLOWED: {
    status: 409,
    message: 'This store is not closing, or its 30 days are over',
  },
  STORE_NOT_FOUND: { status: 404, message: 'Store not found' },
} as const satisfies ErrorCatalog;
export function storeError(code: keyof typeof STORE_ERRORS): AppError {
  return new AppError(code, STORE_ERRORS[code]);
}
