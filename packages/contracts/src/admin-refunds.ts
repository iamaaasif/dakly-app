import { z } from 'zod';

import type { AiTopUpRefundBlock } from './ai-credits';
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
  // Set when the payment bought AI credits: staff refund those in full, and only while unused.
  aiTopUp: { credits: number; blockedReason: AiTopUpRefundBlock | null } | null;
};
export type RefundablePaymentsResponse = { payments: RefundablePayment[] };

export type RefundResponse = {
  id: string;
  status: (typeof refundStatuses)[number];
  amountPoisha: number;
  gatewayRefundId: string | null;
};

// Nagad has no refund API, so staff refund in its merchant panel and record it here.
export const recordRefundRequestSchema = refundRequestSchema.extend({
  gatewayReference: z.string().trim().min(3).max(100),
});
export type RecordRefundRequest = z.infer<typeof recordRefundRequestSchema>;

// A refund left pending by a silent gateway is settled by what the gateway panel shows.
export const resolveRefundRequestSchema = z.discriminatedUnion('outcome', [
  z.strictObject({
    outcome: z.literal('refunded'),
    gatewayReference: z.string().trim().min(3).max(100),
    reason: supportReasonSchema,
    confirmed: z.literal(true, { error: 'Confirm what the gateway shows' }),
  }),
  z.strictObject({
    outcome: z.literal('not_refunded'),
    reason: supportReasonSchema,
    confirmed: z.literal(true, { error: 'Confirm what the gateway shows' }),
  }),
]);
export type ResolveRefundRequest = z.infer<typeof resolveRefundRequestSchema>;

export type PendingRefund = {
  id: string;
  paymentIntentId: string;
  amountPoisha: number;
  reason: string;
  createdAt: string;
};
export type PendingRefundsResponse = { refunds: PendingRefund[] };

// A pending refund in any shop, for the staff queue. The shop name is not read across shops; staff
// open the shop by id.
export type StalledRefund = {
  storeId: string;
  refundId: string;
  paymentIntentId: string;
  amountPoisha: number;
  createdAt: string;
};
export type StalledRefundsResponse = { refunds: StalledRefund[] };
