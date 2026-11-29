import { AppError, type ErrorCatalog } from '../platform/errors/app-error';

const DATA_REQUEST_ERRORS = {
  DATA_REQUEST_DENIED: { status: 403, message: 'Only the Owner can make a data request' },
  DATA_REQUEST_ALREADY_OPEN: {
    status: 409,
    message: 'There is already an open request of this kind',
  },
  DATA_REQUEST_NOT_FOUND: { status: 404, message: 'Data request not found' },
  DATA_REQUEST_NOT_OPEN: { status: 409, message: 'This request was already claimed or finished' },
  DATA_REQUEST_NOT_YOURS: {
    status: 409,
    message: 'Claim this request first; only the staff member who claimed it can finish it',
  },
} as const satisfies ErrorCatalog;

export const dataRequestError = (code: keyof typeof DATA_REQUEST_ERRORS) =>
  new AppError(code, DATA_REQUEST_ERRORS[code]);
