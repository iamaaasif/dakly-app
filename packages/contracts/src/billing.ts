import { z } from 'zod';

export const billingCycles = ['monthly', 'quarterly', 'yearly'] as const;
export const subscriptionStatuses = [
  'trialing',
  'active',
  'past_due',
  'read_only',
  'cancelled',
] as const;
export const renewalMethods = ['bkash_agreement', 'pay_link'] as const;
export const invoiceKinds = ['invoice', 'credit_note'] as const;
export const invoiceStatuses = ['open', 'paid', 'void'] as const;
export const invoicePaymentMethods = ['bkash', 'nagad', 'bangla_qr'] as const;
export const invoicePurchaseKinds = ['subscription', 'ai_top_up', 'sms_pack'] as const;
export const couponKinds = ['percent', 'amount'] as const;
export const couponDurations = ['once', 'months', 'forever'] as const;
export const planTrialDaysSchema = z.number().int().min(0).max(90);
export const couponDurationSchema = z.discriminatedUnion('duration', [
  z.strictObject({ duration: z.literal('once'), durationMonths: z.null() }),
  z.strictObject({
    duration: z.literal('months'),
    durationMonths: z.number().int().min(1).max(36),
  }),
  z.strictObject({ duration: z.literal('forever'), durationMonths: z.null() }),
]);
// Prepaid balances. WhatsApp is in poisha; SMS and AI top-ups are counts.
export const wallets = ['whatsapp_poisha', 'sms_credits', 'ai_conversations'] as const;
export const walletEntryKinds = [
  'top_up',
  'charge',
  'reserve',
  'release',
  'refund',
  'adjustment',
  'expiry',
] as const;
// Plan allowances consumed through UsageService.consume.
export const usageUnits = [
  'ai_conversation',
  'ai_content',
  'ai_ask',
  'ai_scan',
  'ai_reply_draft',
] as const;
export type UsageUnit = (typeof usageUnits)[number];
export const usageSources = ['allowance', 'top_up'] as const;
// A plan is the base subscription; an add-on (Chats AI tiers) is bought on top of one.
export const planKinds = ['plan', 'add_on'] as const;
export const subscriptionItemStatuses = ['active', 'cancelled'] as const;

export const planLimitsSchema = z.record(z.string(), z.number().int().nonnegative());
export type PublicPlan = {
  code: string;
  name: string;
  monthlyPricePoisha: number;
  quarterlyPricePoisha: number;
  yearlyPricePoisha: number;
  trialDays: number;
  limits: z.infer<typeof planLimitsSchema>;
};
export type PlansResponse = {
  plans: PublicPlan[];
  recommendations: Record<string, string>;
};

// Standard VAT on Dakly subscriptions. It moves to a platform setting when invoices are issued
// (PAY-8); until then the plan page and the invoice both read this one number.
export const subscriptionVatBasisPoints = 1500;

export type UsageMeter = {
  key:
    'customers' | 'seats' | 'automations' | 'ai_conversation' | 'ai_content' | 'ai_ask' | 'ai_scan';
  used: number;
  // 0 means the plan does not include the item, unless isUnlimited is set.
  allowance: number;
  // Only the automations meter can be unlimited: no plan caps it today.
  isUnlimited?: boolean;
};

export const aiUsageTypes = [
  'chat_reply',
  'photo',
  'voice',
  'ad_photo',
  'content',
  'answer_polish',
  'other',
] as const;
export type AiUsageType = (typeof aiUsageTypes)[number];

export type AiUsageCredit = UsageMeter & {
  key: 'ai_conversation' | 'ai_content' | 'ai_ask' | 'ai_scan';
};

// One total for the design's single credit pool. Plan figures count each unit at its credit weight.
export type AiCredits = {
  total: number;
  fromPlan: number;
  purchased: number;
  planAllowance: number;
  planResetsAt: string;
};

export type AiUsage = {
  periodStart: string;
  periodEnd: string;
  credits: AiUsageCredit[];
  // What the credits were spent on this period, one row per type in a fixed order.
  breakdown: { type: AiUsageType; used: number }[];
  aiCredits: AiCredits;
};

export type PlanOverview = {
  planCode: string;
  planName: string;
  status: (typeof subscriptionStatuses)[number];
  billingCycle: (typeof billingCycles)[number];
  pricePoisha: number;
  vatRateBasisPoints: number;
  nextBillPoisha: number;
  trialEndsAt: string | null;
  periodStart: string;
  periodEnd: string;
  isCancellationScheduled: boolean;
  // The plan the next period starts with, when it is not the current one.
  pendingPlanName: string | null;
  // The cycle the next period bills on, when it is not the current one.
  pendingBillingCycle: (typeof billingCycles)[number] | null;
  renewalMethod: (typeof renewalMethods)[number];
  usage: UsageMeter[];
  aiCredits: AiCredits;
};

export function addSubscriptionVat(amountPoisha: number): number {
  return amountPoisha + Math.round((amountPoisha * subscriptionVatBasisPoints) / 10_000);
}

export type InvoiceLine = { name: string; amountPoisha: number };
export type InvoiceBillTo = {
  name: string;
  email: string | null;
  address: string | null;
  vatBin: string | null;
};
export type InvoiceSummary = {
  id: string;
  number: string;
  kind: (typeof invoiceKinds)[number];
  status: (typeof invoiceStatuses)[number];
  issuedAt: string;
  paidAt: string | null;
  description: string;
  subtotalPoisha: number;
  vatPoisha: number;
  totalPoisha: number;
  // Null on invoices issued before these fields existed, and where the gateway gave no value.
  periodStart: string | null;
  periodEnd: string | null;
  paymentMethod: (typeof invoicePaymentMethods)[number] | null;
  // A masked display string such as 01712-•••821. The full number is never stored.
  paymentReference: string | null;
  purchaseKind: (typeof invoicePurchaseKinds)[number] | null;
};
export const invoiceListQuerySchema = z.strictObject({
  limit: z.coerce.number().int().min(1).max(100).default(100),
  cursor: z.uuid().optional(),
});
export type InvoicePaymentMethod = (typeof invoicePaymentMethods)[number];
export type InvoiceListQuery = z.infer<typeof invoiceListQuerySchema>;
export type InvoiceListResponse = { invoices: InvoiceSummary[]; nextCursor: string | null };
export type InvoiceDetail = InvoiceSummary & {
  lines: InvoiceLine[];
  billTo: InvoiceBillTo;
  vatRateBasisPoints: number;
};

// Leaving billingCycle out keeps the cycle the shop has, or the one already scheduled.
export const changePlanSchema = z.strictObject({
  planCode: z.string().trim().min(1).max(50),
  billingCycle: z.enum(billingCycles).optional(),
});
export type ChangePlanInput = z.infer<typeof changePlanSchema>;
export type PlanChangeResult = {
  pendingPlanCode: string | null;
  pendingBillingCycle: (typeof billingCycles)[number] | null;
  effectiveAt: string;
  // Price of the next bill with VAT.
  nextBillPoisha: number;
};
