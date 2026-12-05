import { shippingLabelsPhoneRequired } from '@dakly/contracts/order-shipping-labels';

import { AppError, type ErrorCatalog } from '../platform/errors/app-error';

const ORDER_ERRORS = {
  PRODUCT_HAS_OPEN_ORDERS: {
    status: 409,
    message: 'Finish or cancel open orders before deleting this product.',
  },
  PRODUCT_VARIANT_IN_OPEN_ORDERS: {
    status: 409,
    message: 'Finish or cancel open orders before removing this variant',
  },
  ORDER_TOTAL_INVALID: {
    status: 400,
    message: 'Order totals are too large or a line discount exceeds its price',
  },
  ORDER_ITEM_OUT_OF_STOCK: { status: 409, message: 'An item on this order is out of stock' },
  ORDER_PRICE_REQUIRED: { status: 409, message: 'Set a price for each item before ordering' },
  ORDER_CHANGED: {
    status: 409,
    message: 'This order changed. Close the form and reopen it to edit.',
  },
  ORDER_NOT_EDITABLE: { status: 409, message: 'This order can no longer be edited' },
  ORDER_ADVANCE_BREAKDOWN_REQUIRED: {
    status: 409,
    message: 'Reconcile the earlier payment link before making a new one',
  },
  ORDER_LEGACY_ADVANCE_CONFLICT: {
    status: 409,
    message: 'This order already has a different advance breakdown or source record',
  },
  ORDER_LEGACY_ADVANCE_TOTAL_INVALID: {
    status: 409,
    message: 'The advances and collected COD cannot exceed the order total',
  },
  ORDER_ADVANCE_ALREADY_PAID: { status: 409, message: 'An advance has already been recorded' },
  ORDER_DELIVERED_QUANTITY_INVALID: {
    status: 400,
    message: 'Enter a valid delivered quantity for every item',
  },
  ORDER_NOT_PAYABLE: { status: 409, message: 'This order cannot take a payment link' },
  ORDER_COD_NOT_COLLECTABLE: { status: 409, message: 'COD cannot be recorded for this order' },
  ORDER_EXPORT_NOT_ALLOWED: { status: 403, message: 'You cannot download order lists' },
  ORDER_SHIPPING_LABELS_PHONE_REQUIRED: {
    status: 403,
    message: shippingLabelsPhoneRequired,
  },
  ORDER_EXPORT_TOO_LARGE: {
    status: 400,
    message: 'Too many order lines to download at once. Narrow the filters',
  },
  ORDER_NOT_FOUND: { status: 404, message: 'Order not found' },
  ORDER_FILL_UNAVAILABLE: {
    status: 503,
    message: 'Dakly AI could not read this chat right now. Type the details instead',
  },
  ORDER_CONFIRMATION_RATE_LIMITED: {
    status: 429,
    message: 'Too many taps. Try again in a minute',
  },
  ORDER_LINK_NOT_FOUND: { status: 404, message: 'This order link does not work' },
  ORDER_LINK_RATE_LIMITED: { status: 429, message: 'Too many requests. Try again later' },
  ORDER_LINK_PHONE_LIMIT: {
    status: 429,
    message: 'This phone number has reached the daily order limit. Call the shop to order',
  },
  ORDER_LINK_BOT_CHECK_FAILED: {
    status: 400,
    message: 'We could not check that you are a person. Reload the page and try again',
  },
  ORDER_ADVANCE_REQUIRED: {
    status: 409,
    message: 'This customer must pay the delivery charge in advance before the order is confirmed',
  },
  ORDER_REOPEN_STOCK_SHORT: {
    status: 409,
    message: 'There is not enough stock to reopen this order. Add stock first, then try again',
  },
  ORDER_REOPEN_REFUNDED: {
    status: 409,
    message: 'The refund for this order is already paid, so it cannot be reopened',
  },
  ORDER_STAGE_NOT_ALLOWED: { status: 409, message: 'This order cannot move to that stage' },
} as const satisfies ErrorCatalog;

export function orderError(code: keyof typeof ORDER_ERRORS): AppError {
  return new AppError(code, ORDER_ERRORS[code]);
}
