import { z } from 'zod';

import { changePlanSchema } from './billing';

export const gateways = ['bkash', 'nagad', 'city_bank'] as const;
export const releaseOnePaymentGateways: readonly (typeof gateways)[number][] = ['nagad'];
export const paymentGatewaySchema = z.enum(gateways);
export const paymentGateways = [...gateways, 'manual'] as const;
export const gatewayModes = ['live', 'sandbox'] as const;
export const gatewayCredentialStatuses = ['connected', 'needs_attention', 'disconnected'] as const;

export const connectNagadShopSchema = z.strictObject({
  mode: z.enum(gatewayModes),
  merchantId: z
    .string()
    .trim()
    .min(1)
    .max(100)
    .regex(/^[A-Za-z0-9_-]+$/),
  merchantPrivateKey: z.string().trim().min(1).max(6000),
  nagadPublicKey: z.string().trim().min(1).max(6000),
});
export type ConnectNagadShop = z.infer<typeof connectNagadShopSchema>;
export const replaceNagadShopSchema = connectNagadShopSchema.omit({ mode: true });
export type ReplaceNagadShop = z.infer<typeof replaceNagadShopSchema>;
export type NagadShopCredential = {
  id: string;
  mode: (typeof gatewayModes)[number];
  status: (typeof gatewayCredentialStatuses)[number];
};

export type NagadShopAccounts = { accounts: NagadShopCredential[]; callbackUrl: string };

// billing: Dakly is the merchant. shop: the shop's own merchant account (D14).
export const paymentFlows = ['billing', 'shop'] as const;
export const paymentPurposes = [
  'order_advance',
  'order_full',
  'subscription',
  'whatsapp_top_up',
  'sms_pack',
  'ai_top_up',
] as const;
export const paymentIntentStatuses = [
  'created',
  'pending',
  'succeeded',
  'failed',
  'cancelled',
  'expired',
  'needs_review',
  'partially_refunded',
  'refunded',
  'disputed',
] as const;
export const paymentReviewReasons = [
  'amount_mismatch',
  'duplicate',
  'late_success',
  'manual_unverified',
] as const;
export const paymentEventKinds = [
  'created',
  'sent',
  'opened',
  'redirected',
  'callback',
  'verified',
  'status_changed',
  'refund_requested',
  'refund_result',
  'dispute',
] as const;
export const refundStatuses = [
  'requested',
  'pending',
  'succeeded',
  'failed',
  'recorded_manually',
] as const;
export const settlementLineStatuses = [
  'matched',
  'unmatched',
  'gateway_error',
  'refunded',
  'escalated',
] as const;

const intentFields = {
  gateway: paymentGatewaySchema,
  amountPoisha: z.int().positive(),
  expiresAt: z.date(),
};

export const createPaymentIntentSchema = z.discriminatedUnion('flow', [
  z.strictObject({
    ...intentFields,
    flow: z.literal('billing'),
    purpose: z.enum(['subscription', 'whatsapp_top_up', 'sms_pack', 'ai_top_up']),
    invoiceId: z.uuid().optional(),
  }),
  z.strictObject({
    ...intentFields,
    flow: z.literal('shop'),
    purpose: z.enum(['order_advance', 'order_full']),
    orderId: z.uuid().optional(),
    credentialId: z.uuid(),
  }),
]);

export const startSubscriptionPaymentSchema = z.strictObject({
  gateway: paymentGatewaySchema,
  upgradePlanCode: changePlanSchema.shape.planCode.optional(),
  maximumAmountPoisha: z.int().positive().optional(),
});
export type StartSubscriptionPayment = z.infer<typeof startSubscriptionPaymentSchema>;
export const subscriptionUpgradeQuoteSchema = changePlanSchema.pick({ planCode: true });
export type SubscriptionUpgradeQuote = {
  periodEnd: string;
  remainingPricePoisha: number;
  unusedCreditPoisha: number;
  vatPoisha: number;
  amountPoisha: number;
};
export type SubscriptionPaymentCheckout = { redirectUrl: string };
export type SubscriptionPaymentTerms = {
  periodEnd: string;
  planId: string;
  billingCycle: 'monthly' | 'quarterly' | 'yearly';
  upgrade?: { fromPlanId: string; pricePoisha: number; subtotalPoisha: number };
};

export type CreatePaymentIntent = z.infer<typeof createPaymentIntentSchema>;

export const paymentCallbackSchema = z.strictObject({
  eventId: z.string().min(1).max(512),
  merchantReference: z.string().min(1).max(512),
});

export const orderPaymentLinkKinds = ['advance', 'full'] as const;

export const orderPaymentLinkCodeSchema = z.uuidv4();
export const startCustomerPaymentSchema = z.strictObject({
  botCheckToken: z.string().min(1).max(2048),
});
export type StartCustomerPayment = z.infer<typeof startCustomerPaymentSchema>;
export type CustomerPaymentQuote = {
  amountPoisha: number;
  expiresAt: string;
  status: 'created' | 'pending';
};

// An advance defaults to the delivery charge. The amount of a full payment is the unpaid rest of
// the order, so only an advance can name an amount.
export const createOrderPaymentLinkSchema = z
  .strictObject({
    gateway: paymentGatewaySchema,
    credentialId: z.uuid(),
    kind: z.enum(orderPaymentLinkKinds),
    amountPoisha: z.int().positive().optional(),
    expiresInHours: z.int().min(1).max(168).default(24),
  })
  .refine((input) => input.kind === 'advance' || input.amountPoisha === undefined, {
    path: ['amountPoisha'],
    message: 'Only an advance can name an amount',
  });

export type CreateOrderPaymentLink = z.infer<typeof createOrderPaymentLinkSchema>;

export const shopRefundApprovalLimitPoisha = 500_000;
export const recordShopRefundSchema = z.strictObject({
  amountPoisha: z.int().positive(),
  reason: z.string().trim().min(1).max(200),
  gatewayReference: z.string().trim().min(3).max(100),
  idempotencyKey: z.uuid(),
  code: z
    .string()
    .regex(/^\d{6}$/u)
    .optional(),
});
export type RecordShopRefund = z.infer<typeof recordShopRefundSchema>;
export type RecordedShopRefund = {
  id: string;
  status: 'recorded_manually';
  amountPoisha: number;
};

export const reconcileLegacyOrderAdvanceSchema = z.strictObject({
  manualAdvancePaidPoisha: z.int().nonnegative(),
  evidenceReference: z
    .string()
    .trim()
    .regex(
      /^[\p{L}\p{N}][\p{L}\p{N}\p{M}._/-]{2,79}$/u,
      'Enter the original order record or receipt reference',
    ),
});
export type ReconcileLegacyOrderAdvance = z.infer<typeof reconcileLegacyOrderAdvanceSchema>;

export type LegacyOrderReconciliation =
  | { status: 'not_required' }
  | { status: 'waiting_for_gateway'; unresolvedPayments: number }
  | { status: 'needs_manual_evidence'; gatewayAdvancePoisha: number }
  | { status: 'reconciled'; advancePaidPoisha: number; codAmountPoisha: number };

export type LegacyOrderRecheckResult = { scheduledPayments: number };

export type OrderPaymentLink = {
  id: string;
  gateway: (typeof paymentGateways)[number];
  kind: (typeof orderPaymentLinkKinds)[number];
  amountPoisha: number;
  status: (typeof paymentIntentStatuses)[number];
  isVoided: boolean;
  refundablePoisha: number;
  gatewayTransactionId?: string | null;
  expiresAt: string;
  url: string;
};
