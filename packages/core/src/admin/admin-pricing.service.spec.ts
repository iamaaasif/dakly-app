import { describe, expect, it } from 'vitest';

import { AdminPricingService } from './admin-pricing.service';

describe('AdminPricingService', () => {
  const pricing = new AdminPricingService().read();

  it('lists each plan with its cycle prices and one AI credits figure', () => {
    const growth = pricing.plans.find((plan) => plan.code === 'growth');
    expect(growth).toMatchObject({
      monthlyPricePoisha: 349_000,
      quarterlyPricePoisha: 942_300,
      yearlyPricePoisha: 3_350_400,
      aiCredits: 2_000,
    });
  });

  it('gives Starter, Growth and Pro the agreed placeholder credits', () => {
    const credits = pricing.plans.map((plan) => [plan.code, plan.aiCredits]);
    expect(credits).toEqual([
      ['free', 100],
      ['starter', 500],
      ['growth', 2_000],
      ['pro', 8_000],
    ]);
  });

  it('shows cycle discounts, credit weights, packs and the custom rate', () => {
    expect(pricing.cycles).toEqual([
      { cycle: 'monthly', months: 1, discountPercent: 0 },
      { cycle: 'quarterly', months: 3, discountPercent: 10 },
      { cycle: 'yearly', months: 12, discountPercent: 20 },
    ]);
    expect(pricing.creditWeights).toContainEqual({ unit: 'ai_content', credits: 5 });
    expect(pricing.aiTopUp.packs.map((pack) => pack.credits)).toEqual([1_000, 5_000, 10_000]);
    expect(pricing.aiTopUp.custom).toMatchObject({ minPoisha: 20_000, creditsPerStep: 250 });
  });
});
