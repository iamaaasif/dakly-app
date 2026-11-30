import { aiTopUpRefundBlockMessages, type AiTopUpRefundBlock } from '@dakly/contracts/ai-credits';

import { AppError, type ErrorCatalog } from '../platform/errors/app-error';

const AI_CREDITS_ERRORS = {
  AI_TOP_UP_PACK_NOT_FOUND: { status: 404, message: 'This AI credit pack does not exist' },
  AI_TOP_UP_AMOUNT_INVALID: {
    status: 400,
    message: 'Choose an amount between the minimum and maximum, in whole steps',
  },
  AI_TOP_UP_QUOTE_NOT_FOUND: { status: 404, message: 'Quote not found' },
  AI_TOP_UP_QUOTE_EXPIRED: { status: 409, message: 'This price has expired. Get a new one' },
  AI_TOP_UP_GATEWAY_UNAVAILABLE: {
    status: 409,
    message: 'This payment method is not available for AI credits yet',
  },
  AI_TOP_UP_PURCHASE_NOT_FOUND: { status: 404, message: 'Purchase not found' },
} as const satisfies ErrorCatalog;

export function aiCreditsError(code: keyof typeof AI_CREDITS_ERRORS): AppError {
  return new AppError(code, AI_CREDITS_ERRORS[code]);
}

export function aiTopUpRefundNotAllowed(reason: AiTopUpRefundBlock): AppError {
  return new AppError('AI_TOP_UP_REFUND_NOT_ALLOWED', {
    status: 409,
    message: aiTopUpRefundBlockMessages[reason],
  });
}
