// Plan details and prices until the admin panel owns them. Every number here is a placeholder:
// change it in this file, nowhere else. Money is in poisha; prices are before VAT.
// The plan limits also seed the database, so a changed limit needs `pnpm --filter @dakly/db db:seed`
// on an existing database.

export const billingCycleNames = ['monthly', 'quarterly', 'yearly'] as const;
export type PricingCycle = (typeof billingCycleNames)[number];

// Months one bill covers; period ends read it.
export const monthsPerBillingCycle = { monthly: 1, quarterly: 3, yearly: 12 } as const;

// Percent off the monthly price times the months in the cycle.
export const cycleDiscountPercent = {
  monthly: 0,
  quarterly: 10,
  yearly: 20,
} as const satisfies Record<PricingCycle, number>;

// The plan limit that holds the monthly AI credits. One number covers chat replies, Ask Dakly,
// content drafts and Khata pages; each unit takes its weight below. Free reply drafts keep their
// own limits and never take from it.
export const aiCreditsLimit = 'ai_credits';

// Credits one unit of AI work takes from the shared pool. Placeholders from
// docs/plans/ai-credit-pricing.md; a unit missing here (free reply drafts) never takes purchased
// credits.
export const aiCreditWeights = {
  ai_conversation: 1,
  ai_ask: 2,
  ai_content: 5,
  ai_scan: 5,
} as const;

export type PlanDetails = {
  code: string;
  name: string;
  monthlyPricePoisha: number;
  trialDays: number;
  limits: Record<string, number>;
};

export const planCatalogue = [
  {
    code: 'free',
    name: 'Free',
    monthlyPricePoisha: 0,
    trialDays: 0,
    limits: {
      customers: 500,
      seats: 1,
      ai_credits: 100,
      ai_reply_draft: 10,
      ai_reply_draft_credits: 1,
    },
  },
  {
    code: 'starter',
    name: 'Starter',
    monthlyPricePoisha: 149_000,
    trialDays: 14,
    limits: {
      customers: 2_000,
      seats: 2,
      ai_credits: 500,
      ai_reply_draft: 50,
      ai_reply_draft_credits: 1,
    },
  },
  {
    code: 'growth',
    name: 'Growth',
    monthlyPricePoisha: 349_000,
    trialDays: 14,
    limits: {
      customers: 10_000,
      seats: 5,
      ai_credits: 2_000,
      ai_reply_draft: 200,
      ai_reply_draft_credits: 1,
    },
  },
  {
    code: 'pro',
    name: 'Pro',
    monthlyPricePoisha: 799_000,
    trialDays: 14,
    limits: {
      customers: 50_000,
      seats: 15,
      ai_credits: 8_000,
      ai_reply_draft: 500,
      ai_reply_draft_credits: 1,
    },
  },
] as const satisfies readonly PlanDetails[];

// Price of one bill. Rounded to whole taka so a bill never shows paisa.
export function cyclePricePoisha(monthlyPricePoisha: number, cycle: PricingCycle): number {
  const full = monthlyPricePoisha * monthsPerBillingCycle[cycle];
  const discounted = (full * (100 - cycleDiscountPercent[cycle])) / 100;
  return Math.round(discounted / 100) * 100;
}
