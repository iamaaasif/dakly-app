import { z } from 'zod';

import {
  changePlanSchema,
  type InvoiceListResponse,
  type billingCycles,
  type subscriptionStatuses,
} from './billing';
import type { paymentGateways, paymentIntentStatuses, paymentPurposes } from './payments';
import type { StaffIdentity } from './staff-auth';
import { supportReasonSchema } from './support';

export const shopBillingEditRoles: StaffIdentity['role'][] = ['super_admin', 'finance'];
export const shopBillingViewRoles: StaffIdentity['role'][] = [...shopBillingEditRoles, 'analyst'];

export const shopBillingQuerySchema = z.strictObject({
  invoiceCursor: z.uuid().optional(),
  paymentCursor: z.uuid().optional(),
});

const confirmation = { reason: supportReasonSchema, confirmed: z.literal(true) };
export const shopBillingChangeSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('trial'), trialEndsAt: z.iso.datetime(), ...confirmation }),
  z.strictObject({
    kind: z.literal('plan'),
    planCode: changePlanSchema.shape.planCode,
    ...confirmation,
  }),
]);

export type ShopBillingQuery = z.infer<typeof shopBillingQuerySchema>;
export type ShopBillingChange = z.infer<typeof shopBillingChangeSchema>;

export type ShopBillingPayment = {
  id: string;
  invoiceId: string | null;
  purpose: (typeof paymentPurposes)[number];
  gateway: (typeof paymentGateways)[number];
  status: (typeof paymentIntentStatuses)[number];
  amountPoisha: number;
  verifiedAmountPoisha: number | null;
  refundedPoisha: number;
  isSandbox: boolean;
  createdAt: string;
};
export type ShopBillingPayments = { rows: ShopBillingPayment[]; nextCursor: string | null };

export type ShopBillingSubscription = {
  planCode: string;
  planName: string;
  status: (typeof subscriptionStatuses)[number];
  billingCycle: (typeof billingCycles)[number];
  pricePoisha: number;
  currentPeriodStart: string;
  currentPeriodEnd: string;
  trialEndsAt: string | null;
  pendingPlanName: string | null;
  pendingBillingCycle: (typeof billingCycles)[number] | null;
  isCancellationScheduled: boolean;
};

export type ShopBillingResponse = {
  canChange: boolean;
  subscription: ShopBillingSubscription | null;
  plans: { code: string; name: string }[];
  invoices: InvoiceListResponse;
  payments: ShopBillingPayments;
};
