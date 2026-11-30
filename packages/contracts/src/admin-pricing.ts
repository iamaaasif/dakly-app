import type { PricingCycle } from './plan-pricing';

// What staff see on the pricing page. Today it is read from the config files; the same shape can
// come from the database once the admin panel edits pricing.
export type AdminPricing = {
  source: 'config_file';
  plans: {
    code: string;
    name: string;
    trialDays: number;
    monthlyPricePoisha: number;
    quarterlyPricePoisha: number;
    yearlyPricePoisha: number;
    aiCredits: number;
    limits: Record<string, number>;
  }[];
  cycles: { cycle: PricingCycle; months: number; discountPercent: number }[];
  creditWeights: { unit: string; credits: number }[];
  aiTopUp: {
    packs: { id: string; name: string; credits: number; pricePoisha: number }[];
    custom: { minPoisha: number; maxPoisha: number; stepPoisha: number; creditsPerStep: number };
    vatRateBasisPoints: number;
    quoteValidMinutes: number;
    enabledGateways: string[];
  };
};
