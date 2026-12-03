import { describe, expect, it } from 'vitest';

import { leadFollowUpAt, leadTemperature, followUpText } from './later-lead-policy';

const product = {
  isStockTracked: true,
  stockStatus: 'in_stock',
  variants: [{ available: 2, pricePoisha: 165050 }],
} as const;

describe('later lead policy', () => {
  it('uses the last customer message and lands inside the 24-hour window', () => {
    expect(leadFollowUpAt(new Date('2026-11-21T03:00:00Z')).toISOString()).toBe(
      '2026-11-22T01:00:00.000Z',
    );
  });

  it('honors the interest level and declines an uncertain classification', () => {
    expect(leadTemperature('buy_later', 'high', 'hot')).toBe('hot');
    expect(leadTemperature('consider_later', 'high', 'hot')).toBeUndefined();
    expect(leadTemperature('consider_later', 'high', 'hot_and_warm')).toBe('warm');
    expect(leadTemperature('buy_later', 'low', 'hot_and_warm')).toBeUndefined();
    expect(leadTemperature('buy_later', 'high', 'off')).toBeUndefined();
    expect(leadTemperature('order', 'high', 'hot_and_warm')).toBeUndefined();
  });

  it('quotes the current price without a discount in a fixed follow-up line', () => {
    expect(followUpText(product, 'en')).toBe(
      'Are you still interested in the item we discussed? The current price is ৳1,650.50. Reply here if you have a question.',
    );
    expect(followUpText(product, 'bn')).toContain('এখনকার দাম ৳1,650.50');
  });

  it('sends no offer when the product is missing, sold out, or the requested variant is uncertain', () => {
    expect(followUpText(undefined, 'en')).toBeUndefined();
    expect(
      followUpText({ ...product, variants: [{ available: 0, pricePoisha: 165050 }] }, 'en'),
    ).toBeUndefined();
    expect(
      followUpText(
        { ...product, variants: [...product.variants, { available: 0, pricePoisha: 195000 }] },
        'en',
      ),
    ).toBeUndefined();
    expect(
      followUpText({ ...product, isStockTracked: false, stockStatus: 'out_of_stock' }, 'en'),
    ).toBeUndefined();
  });

  it('omits the price for an available product whose variants have different prices', () => {
    const text = followUpText(
      { ...product, variants: [...product.variants, { available: 2, pricePoisha: 195000 }] },
      'en',
    );
    expect(text).toBe(
      'Are you still interested in the item we discussed? Reply here if you have a question.',
    );
  });
});
