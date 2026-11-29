import { AppError, type ErrorCatalog } from '../platform/errors/app-error';

const REALTIME_ERRORS = {
  REALTIME_FULL: { status: 429, message: 'Too many open connections. Close a tab and try again' },
} as const satisfies ErrorCatalog;

export function realtimeError(code: keyof typeof REALTIME_ERRORS): AppError {
  return new AppError(code, REALTIME_ERRORS[code]);
}
