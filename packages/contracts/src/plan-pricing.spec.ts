import { describe, expect, it } from 'vitest';

import { cyclePricePoisha } from './plan-pricing';

describe('cyclePricePoisha', () => {
  it('charges three months less 10 percent for a quarter', () => {
    expect(cyclePricePoisha(349_000, 'quarterly')).toBe(942_300);
  });
  it('charges twelve months less 20 percent for a year', () => {
    expect(cyclePricePoisha(349_000, 'yearly')).toBe(3_350_400);
  });
  it('keeps the monthly price and a free plan free', () => {
    expect(cyclePricePoisha(349_000, 'monthly')).toBe(349_000);
    expect(cyclePricePoisha(0, 'quarterly')).toBe(0);
  });
  it('rounds to whole taka', () => {
    expect(cyclePricePoisha(149_050, 'quarterly') % 100).toBe(0);
  });
});
