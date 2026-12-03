import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import type { AdminPricing } from '@dakly/contracts/admin-pricing';

import { PricingTables } from './pricing-tables';

const pricing: AdminPricing = {
  plans: [
    {
      code: 'growth',
      name: 'Growth',
      trialDays: 14,
      monthlyPricePoisha: 349_000,
      quarterlyPricePoisha: 942_300,
      yearlyPricePoisha: 3_350_400,
      aiCredits: 2_000,
      limits: {},
      retiredAt: null,
    },
  ],
  cycles: [{ cycle: 'quarterly', months: 3, discountPercent: 10 }],
  creditWeights: [{ unit: 'ai_content', credits: 5 }],
  aiTopUp: {
    packs: [{ id: 'pack-1000', name: '1,000 AI credits', credits: 1_000, pricePoisha: 40_000 }],
    custom: { minPoisha: 20_000, maxPoisha: 2_000_000, stepPoisha: 10_000, creditsPerStep: 250 },
    vatRateBasisPoints: 0,
    quoteValidMinutes: 30,
    enabledGateways: ['nagad'],
  },
};

describe('pricing tables', () => {
  it('offers edit controls for live allowances and pack prices when editing is enabled', () => {
    const html = renderToStaticMarkup(
      <PricingTables
        pricing={{
          ...pricing,
          plans: [
            ...pricing.plans,
            { ...pricing.plans[0]!, code: 'retired', name: 'Retired', retiredAt: '2026-12-03' },
          ],
        }}
        onEdit={() => {}}
      />,
    );
    expect(html).toContain('Edit AI credits for Growth');
    expect(html).toContain('Edit price for 1,000 AI credits');
    expect(html).not.toContain('Edit AI credits for Retired');
  });
  it('shows plan credits, cycle discounts, credit weights, packs and the custom rate', () => {
    const html = renderToStaticMarkup(<PricingTables pricing={pricing} />);
    for (const text of [
      'Growth',
      '2,000',
      '10%',
      'Content draft',
      '1,000 AI credits',
      '250 credits',
      'nagad',
    ])
      expect(html).toContain(text);
    expect(html).not.toContain('<button');
  });
});
