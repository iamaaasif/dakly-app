import { z } from 'zod';

import { type paymentGateways, type paymentIntentStatuses, type refundStatuses } from './payments';
import { supportReasonSchema } from './support';

// Staff refund Dakly's own billing payments here. Shop payments are refunded by the shop (PAY-6).
export const refundRequestSchema = z.strictObject({
  paymentIntentId: z.uuid(),
  amountPoisha: z.number().int().min(1).max(1_000_000_000),
  reason: supportReasonSchema,
  // The screen makes one key per form, so a double click or a retry never refunds twice.
  idempotencyKey: z.uuid(),
  confirmed: z.literal(true, { error: 'Confirm the refund before sending it' }),
});
export type RefundRequest = z.infer<typeof refundRequestSchema>;

export type RefundablePayment = {
  id: string;
  gateway: (typeof paymentGateways)[number];
  gatewayTransactionId: string | null;
  status: (typeof paymentIntentStatuses)[number];
  paidPoisha: number;
  refundedPoisha: number;
  refundablePoisha: number;
  succeededAt: string | null;
};
export type RefundablePaymentsResponse = { payments: RefundablePayment[] };

export type RefundResponse = {
  id: string;
  status: (typeof refundStatuses)[number];
  amountPoisha: number;
  gatewayRefundId: string | null;
};
