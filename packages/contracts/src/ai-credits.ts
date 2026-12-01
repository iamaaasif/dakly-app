import { z } from 'zod';

import { paymentGatewaySchema } from './payments';

// Every price, credit count and limit here is data from the catalogue and platform settings. The
// numbers in the design are placeholders until the real ones are entered.
export const aiCreditPurchaseStatuses = [
  'pending',
  'paid',
  'failed',
  'cancelled',
  'expired',
  'needs_review',
] as const;

export const aiCreditLedgerKinds = ['grant', 'spend', 'refund_reversal'] as const;

// Why staff cannot refund a top-up. The messages are what the admin screen and the error show.
export const aiTopUpRefundBlockMessages = {
  not_granted: 'The credits were never granted, so there is nothing to take back',
  already_refunded: 'This top-up was already refunded',
  refunds_off: 'Refunds of AI top-ups are switched off',
  window_closed: 'The refund window for this top-up has passed',
  credits_used: 'Credits were used after this top-up, so it cannot be refunded',
  partial_amount: 'A top-up is refunded in full or not at all',
} as const;
export type AiTopUpRefundBlock = keyof typeof aiTopUpRefundBlockMessages;

export const aiCreditQuoteSchema = z.union([
  z.strictObject({ packId: z.string().min(1).max(64) }),
  z.strictObject({ amountPoisha: z.int().positive() }),
]);

export const startAiCreditPurchaseSchema = z.strictObject({
  quoteId: z.uuid(),
  gateway: paymentGatewaySchema,
});

export type AiCreditQuoteInput = z.infer<typeof aiCreditQuoteSchema>;
export type StartAiCreditPurchaseInput = z.infer<typeof startAiCreditPurchaseSchema>;

export type AiCreditPack = { id: string; name: string; credits: number; pricePoisha: number };
export type AiCreditCustomRule = {
  minPoisha: number;
  maxPoisha: number;
  stepPoisha: number;
  creditsPerStep: number;
};
export type AiCreditPacksResponse = {
  packs: AiCreditPack[];
  custom: AiCreditCustomRule | null;
  vatRateBasisPoints: number;
  gateways: z.infer<typeof paymentGatewaySchema>[];
};
export type AiCreditQuote = {
  quoteId: string;
  subtotalPoisha: number;
  vatPoisha: number;
  totalPoisha: number;
  credits: number;
  expiresAt: string;
};
export type AiCreditPurchase = {
  id: string;
  status: (typeof aiCreditPurchaseStatuses)[number];
  credits: number;
  totalPoisha: number;
  invoiceId: string | null;
  redirectUrl: string | null;
  expiresAt: string;
  createdAt: string;
};
