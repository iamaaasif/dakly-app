export const PAYMENT_ERRORS = {
  PAYMENT_INTENT_NOT_FOUND: { status: 404, message: 'Payment intent not found' },
  PAYMENT_CREDENTIAL_UNAVAILABLE: { status: 409, message: 'Connect this payment method first' },
  PAYMENT_EXPIRY_INVALID: { status: 400, message: 'Choose a payment expiry in the future' },
  PAYMENT_ORDER_PAID: { status: 409, message: 'This order is already paid in full' },
  PAYMENT_AMOUNT_INVALID: {
    status: 400,
    message: 'The advance must be more than zero and no more than what is still unpaid',
  },
  PAYMENT_LINK_NOT_FOUND: { status: 404, message: 'Payment link not found' },
  PAYMENT_LINK_BOT_CHECK_FAILED: { status: 403, message: 'Complete the security check' },
  PAYMENT_LINK_START_IN_PROGRESS: {
    status: 409,
    message: 'Checkout is opening. Try again shortly.',
  },
  PAYMENT_LINK_RATE_LIMITED: { status: 429, message: 'Too many payment link requests' },
  PAYMENT_CALLBACK_INVALID: { status: 400, message: 'Payment callback body is required' },
  PAYMENT_CALLBACK_TOO_LARGE: { status: 413, message: 'Payment callback is too large' },
  PAYMENT_CALLBACK_RATE_LIMITED: { status: 429, message: 'Too many payment callbacks' },
  PAYMENT_INSIDE_TRANSACTION: {
    status: 500,
    message: 'Payment gateway requires a separate transaction',
  },
  PAYMENT_GATEWAY_COMING_SOON: {
    status: 409,
    message: 'This payment method is coming soon. Use Nagad.',
  },
  PAYMENT_NAGAD_ACCOUNT_NOT_FOUND: { status: 404, message: 'Nagad account not found' },
  PAYMENT_NAGAD_KEYS_INVALID: { status: 400, message: 'Enter valid Nagad RSA keys' },
  PAYMENT_NAGAD_ALREADY_CONNECTED: {
    status: 409,
    message: 'A Nagad account is already connected in this mode',
  },
  PAYMENT_GATEWAY_UNAVAILABLE: { status: 503, message: 'Payment gateway is unavailable' },
  REFUND_PAYMENT_NOT_REFUNDABLE: {
    status: 409,
    message: 'Only a verified Dakly billing payment can be refunded',
  },
  REFUND_AMOUNT_TOO_HIGH: {
    status: 409,
    message: 'The refund is more than what is left to refund on this payment',
  },
  REFUND_GATEWAY_UNSUPPORTED: {
    status: 409,
    message: 'This gateway cannot refund through its API. Refund in its merchant panel',
  },
  REFUND_NOT_FOUND: { status: 404, message: 'Refund not found' },
  REFUND_NOT_PENDING: { status: 409, message: 'This refund has already been settled' },
  REFUND_STILL_RUNNING: {
    status: 409,
    message: 'The gateway call for this refund may still be running. Try again in a few minutes',
  },
  REFUND_REQUEST_CONFLICT: {
    status: 409,
    message: 'This refund has already been recorded with different details',
  },
  SHOP_PAYMENT_NOT_REFUNDABLE: {
    status: 409,
    message: 'Only a verified shop Nagad payment can be refunded here',
  },
  SHOP_REFUND_LEGACY_BALANCE: {
    status: 409,
    message: 'This order has an earlier advance with no recorded payment breakdown',
  },
  SHOP_REFUND_FORBIDDEN: { status: 403, message: 'Only a shop owner or admin can record refunds' },
  SHOP_REFUND_DETAILS_INVALID: {
    status: 400,
    message: 'Enter a refund reason and the Nagad refund reference',
  },
  SHOP_REFUND_AMOUNT_INVALID: { status: 400, message: 'Enter a positive refund amount' },
  SHOP_REFUND_TWO_FACTOR_REQUIRED: {
    status: 403,
    message: "The owner's two-step confirmation is required",
  },
  REFUND_REJECTED: { status: 409, message: 'The gateway refused the refund' },
} as const;
