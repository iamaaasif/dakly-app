import type { AiCreditQuoteInput } from '@dakly/contracts/ai-credits';
import type { aiTopUpPricing } from '@dakly/contracts/pricing';

import { aiCreditsError } from './ai-credits.errors';

type Pricing = {
  packs: readonly { id: string; credits: number; pricePoisha: number }[];
  custom:
    (typeof aiTopUpPricing)['custom'] | Record<keyof (typeof aiTopUpPricing)['custom'], number>;
  vatRateBasisPoints: number;
};

// The only place a top-up price is worked out. A pack uses its listed price; a custom amount must
// be a whole number of steps between the minimum and maximum.
export function priceTopUp(input: AiCreditQuoteInput, pricing: Pricing) {
  const { vatRateBasisPoints } = pricing;
  if ('packId' in input) {
    const pack = pricing.packs.find((candidate) => candidate.id === input.packId);
    if (!pack) throw aiCreditsError('AI_TOP_UP_PACK_NOT_FOUND');
    return withVat(input.packId, pack.credits, pack.pricePoisha, vatRateBasisPoints);
  }
  const { minPoisha, maxPoisha, stepPoisha, creditsPerStep } = pricing.custom;
  const { amountPoisha } = input;
  if (amountPoisha < minPoisha || amountPoisha > maxPoisha || amountPoisha % stepPoisha !== 0)
    throw aiCreditsError('AI_TOP_UP_AMOUNT_INVALID');
  return withVat(
    null,
    (amountPoisha / stepPoisha) * creditsPerStep,
    amountPoisha,
    vatRateBasisPoints,
  );
}

function withVat(
  packCode: string | null,
  credits: number,
  subtotalPoisha: number,
  vatRateBasisPoints: number,
) {
  const vatPoisha = Math.round((subtotalPoisha * vatRateBasisPoints) / 10_000);
  return {
    packCode,
    credits,
    subtotalPoisha,
    vatRateBasisPoints,
    vatPoisha,
    totalPoisha: subtotalPoisha + vatPoisha,
  };
}
