import { describe, expect, it } from 'vitest';

import { priceTopUp } from './ai-credit-quote';

const pricing = {
  packs: [{ id: 'small', credits: 1_000, pricePoisha: 40_000 }],
  custom: { minPoisha: 20_000, maxPoisha: 100_000, stepPoisha: 10_000, creditsPerStep: 250 },
  vatRateBasisPoints: 0,
};

describe('priceTopUp', () => {
  it('prices a pack from the catalogue with no VAT', () => {
    expect(priceTopUp({ packId: 'small' }, pricing)).toMatchObject({
      credits: 1_000,
      subtotalPoisha: 40_000,
      vatPoisha: 0,
      totalPoisha: 40_000,
    });
  });

  it('turns a custom amount into credits by step', () => {
    expect(priceTopUp({ amountPoisha: 60_000 }, pricing)).toMatchObject({
      packCode: null,
      credits: 1_500,
      totalPoisha: 60_000,
    });
  });

  it('accepts the minimum and the maximum', () => {
    expect(priceTopUp({ amountPoisha: 20_000 }, pricing).credits).toBe(500);
    expect(priceTopUp({ amountPoisha: 100_000 }, pricing).credits).toBe(2_500);
  });

  it.each([10_000, 110_000, 25_000])('rejects the custom amount %i', (amountPoisha) => {
    expect(() => priceTopUp({ amountPoisha }, pricing)).toThrow(/amount/i);
  });

  it('rejects an unknown pack', () => {
    expect(() => priceTopUp({ packId: 'missing' }, pricing)).toThrow(/pack/i);
  });

  it('rounds VAT to whole poisha and adds it to the total', () => {
    expect(
      priceTopUp({ packId: 'small' }, { ...pricing, vatRateBasisPoints: 1_501 }),
    ).toMatchObject({
      vatPoisha: 6_004,
      totalPoisha: 46_004,
    });
  });
});
