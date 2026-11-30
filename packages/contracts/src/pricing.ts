// AI top-up prices until the admin panel can edit them. Every number is a placeholder from the
// design; the pricing calculation task replaces them. Money is in poisha. Plan prices are in the
// plan pricing file.
export const aiTopUpPricing = {
  packs: [
    { id: 'pack-1000', name: '1,000 AI credits', credits: 1_000, pricePoisha: 40_000 },
    { id: 'pack-5000', name: '5,000 AI credits', credits: 5_000, pricePoisha: 185_000 },
    { id: 'pack-10000', name: '10,000 AI credits', credits: 10_000, pricePoisha: 350_000 },
  ],
  // A custom amount is a whole number of steps: minimum 200 taka, every 100 taka gives 250 credits.
  custom: { minPoisha: 20_000, maxPoisha: 2_000_000, stepPoisha: 10_000, creditsPerStep: 250 },
  vatRateBasisPoints: 0,
  quoteValidMinutes: 30,
  // Only Nagad is live for top-ups. Add a gateway here once its driver is ready.
  enabledGateways: ['nagad'],
  // Staff can refund a top-up only while it is fully unused. The window and the switch are
  // placeholders like the prices above.
  refund: { isEnabled: true, windowDays: 7 },
} as const;
