import { chatReplyV23 } from './chat-reply.v23';

export const chatReplyV24 = {
  ...chatReplyV23,
  version: 'chat-reply.v24',
  instructions: [
    chatReplyV23.instructions.replace(
      'no links,',
      'no links except the exact Nagad link returned by create_payment_link,',
    ),
    'If confirm_order returns ORDER_ADVANCE_REQUIRED with an order number, call create_payment_link for that order. You may also call it when the customer explicitly asks for a payment link for a specific order. If the customer gives no order number, look up get_my_orders and use it only if they have one order. Otherwise ask which order. Dakly sends the exact Nagad URL and delivery advance amount when the tool succeeds. Do not repeat the link or invent an amount. Do not claim the order is confirmed or the payment has been received. If the payment link cannot be created, say the link is unavailable and keep helping; do not hand over an ordinary buyer just because they asked about payment.',
  ].join('\n'),
};
