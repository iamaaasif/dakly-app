import { AppError, type ErrorCatalog } from '../platform/errors/app-error';

const BILLING_ERRORS = {
  PLAN_NOT_FOUND: { status: 404, message: 'Plan not found' },
  PLAN_CODE_TAKEN: { status: 409, message: 'A plan with this code already exists' },
  PLAN_ALLOWANCE_CHANGED: {
    status: 409,
    message:
      'The AI allowance changed while this form was open. Close and reopen it to see the new allowance.',
  },
  PLAN_RETIRED: { status: 409, message: 'This plan is retired and can no longer be changed' },
  PLAN_NEEDS_PAYMENT: { status: 409, message: 'This plan needs payment before it can start' },
  CYCLE_NOT_OFFERED: {
    status: 409,
    message: 'This plan is not offered for that billing cycle yet',
  },
  PLAN_UNCHANGED: { status: 409, message: 'You are already on this plan' },
  SUBSCRIPTION_UPGRADE_QUOTE_CHANGED: {
    status: 409,
    message: 'The upgrade price changed. Take another look at the price before paying.',
  },
  SUBSCRIPTION_UPGRADE_NOT_AVAILABLE: {
    status: 409,
    message: 'An immediate upgrade is not available for this plan and billing period',
  },
  SUBSCRIPTION_PAYMENT_NOT_DUE: { status: 409, message: 'There is no plan payment due' },
  SUBSCRIPTION_PAYMENT_PENDING: {
    status: 409,
    message: 'A plan payment is already in progress. Check again in a few minutes.',
  },
  SUBSCRIPTION_REMINDER_IN_PROGRESS: {
    status: 409,
    message: 'Plan reminder delivery is in progress',
  },
  SUBSCRIPTION_PLAN_CHANGE_NOT_ALLOWED: {
    status: 409,
    message: 'A cancelled subscription or one scheduled for cancellation cannot change plans',
  },
  SUBSCRIPTION_TRIAL_EXTENSION_INVALID: {
    status: 409,
    message: 'Choose a later date for a subscription still on trial',
  },
  SUBSCRIPTION_CHECKOUT_STORE_CLOSING: {
    status: 409,
    message: 'Store recovery is required before starting a plan payment',
  },
  SUBSCRIPTION_NOT_FOUND: { status: 404, message: 'This store has no plan' },
  STORE_READ_ONLY: {
    status: 402,
    message: 'Your store is read-only because the plan is unpaid. Pay now to start again',
  },
} as const satisfies ErrorCatalog;
export function billingError(code: keyof typeof BILLING_ERRORS): AppError {
  return new AppError(code, BILLING_ERRORS[code]);
}
