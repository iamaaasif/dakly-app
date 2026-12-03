import { z } from 'zod';

import { recordRefundRequestSchema, refundRequestSchema } from './admin-refunds';
import { type gateways, type settlementLineStatuses } from './payments';
import { supportReasonSchema } from './support';

export const settlementLineActions = ['gateway_error', 'escalated'] as const;

export const settlementLineActionSchema = z.strictObject({
  action: z.enum(settlementLineActions),
  reason: supportReasonSchema,
  confirmed: z.literal(true, { error: 'Confirm the effect before saving' }),
});
export type SettlementLineActionInput = z.infer<typeof settlementLineActionSchema>;

export type ReconciliationLine = {
  id: string;
  gateway: (typeof gateways)[number];
  settlementDate: string;
  gatewayTransactionId: string;
  amountPoisha: number;
  feePoisha: number;
  status: (typeof settlementLineStatuses)[number];
  note: string | null;
};
export type ReconciliationQueueResponse = { lines: ReconciliationLine[] };

export const settlementManualMatchSchema = settlementLineActionSchema
  .omit({ action: true })
  .extend({
    paymentIntentId: z.uuid(),
  });
export type SettlementManualMatchInput = z.infer<typeof settlementManualMatchSchema>;

export const settlementRefundSchema = refundRequestSchema.omit({ paymentIntentId: true });
export const settlementRecordRefundSchema = recordRefundRequestSchema.omit({
  paymentIntentId: true,
});
export type SettlementRefundInput = z.infer<typeof settlementRefundSchema>;
export type SettlementRecordRefundInput = z.infer<typeof settlementRecordRefundSchema>;

export const settlementPageSchema = z.strictObject({ after: z.uuid().optional() });
export type SettlementPage = z.infer<typeof settlementPageSchema>;
export type MatchedSettlementResponse = { lines: ReconciliationLine[]; next: string | null };
export type UnconfirmedSettlementResponse = {
  payments: {
    id: string;
    storeId: string;
    gateway: (typeof gateways)[number];
    gatewayTransactionId: string | null;
    amountPoisha: number;
    succeededAt: string;
  }[];
  next: string | null;
};
