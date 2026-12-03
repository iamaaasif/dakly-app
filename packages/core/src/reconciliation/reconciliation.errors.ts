import { AppError } from '../platform/errors/app-error';

const errors = {
  SETTLEMENT_PAYMENT_NOT_FOUND: {
    status: 404,
    message: 'Verified live Dakly payment not found',
  },
  SETTLEMENT_PAYMENT_NOT_MATCHABLE: {
    status: 409,
    message: 'Choose an unconfirmed payment with the same gateway and gross amount',
  },
  SETTLEMENT_LINE_NOT_MATCHED: {
    status: 409,
    message: 'Match this line to its payment before issuing a refund',
  },
  SETTLEMENT_LINE_NOT_FOUND: { status: 404, message: 'Settlement line not found' },
  SETTLEMENT_LINE_NOT_OPEN: {
    status: 409,
    message: 'This line is already matched or closed',
  },
} as const;
export const reconciliationError = (code: keyof typeof errors) => new AppError(code, errors[code]);
