// The one place for Dakly's own prices until the admin panel can edit them. Every number is a
// placeholder from the design; the pricing calculation task replaces them. Money is in poisha.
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
} as const;

export const planPricing = [
  {
    code: 'starter',
    name: 'Starter',
    monthlyPricePoisha: 149_000,
    limits: { customers: 2_000, aiCredits: 500, teamMembers: 2, automations: 3 },
  },
  {
    code: 'growth',
    name: 'Growth',
    monthlyPricePoisha: 349_000,
    limits: { customers: 10_000, aiCredits: 2_000, teamMembers: 5, automations: null },
  },
  {
    code: 'pro',
    name: 'Pro',
    monthlyPricePoisha: 799_000,
    limits: { customers: 50_000, aiCredits: 8_000, teamMembers: 15, automations: null },
  },
] as const;
