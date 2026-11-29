import { AppError, type ErrorCatalog } from '../platform/errors/app-error';

const INVOICE_ERRORS = {
  INVOICE_NOT_FOUND: { status: 404, message: 'Invoice not found' },
} as const satisfies ErrorCatalog;
export function invoiceError(code: keyof typeof INVOICE_ERRORS): AppError {
  return new AppError(code, INVOICE_ERRORS[code]);
}
