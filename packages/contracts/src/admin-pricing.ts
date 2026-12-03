import { z } from 'zod';

import type { AiCreditPack } from './ai-credits';
import type { PricingCycle } from './plan-pricing';
import { supportReasonSchema } from './support';

export const updateAiCreditPackPriceSchema = z.strictObject({
  pricePoisha: z.number().int().positive(),
  reason: supportReasonSchema,
  confirmed: z.literal(true, { error: 'Confirm the effect before saving' }),
});
export type UpdateAiCreditPackPriceInput = z.infer<typeof updateAiCreditPackPriceSchema>;
export type AdminPricing = {
  plans: {
    code: string;
    name: string;
    trialDays: number;
    monthlyPricePoisha: number;
    quarterlyPricePoisha: number;
    yearlyPricePoisha: number;
    aiCredits: number;
    limits: Record<string, number>;
    retiredAt: string | null;
  }[];
  cycles: { cycle: PricingCycle; months: number; discountPercent: number }[];
  creditWeights: { unit: string; credits: number }[];
  aiTopUp: {
    packs: AiCreditPack[];
    custom: { minPoisha: number; maxPoisha: number; stepPoisha: number; creditsPerStep: number };
    vatRateBasisPoints: number;
    quoteValidMinutes: number;
    enabledGateways: string[];
  };
};
