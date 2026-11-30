import { quantitiesIn } from './manipulation-screen';

const unitPriceKeys = new Set(['unitPriceTaka', 'priceTaka', 'pricesTaka']);

function pricesFor(value: unknown, key: string, found: { units: number[]; totals: number[] }) {
  if (typeof value === 'number') {
    if (unitPriceKeys.has(key)) found.units.push(value);
    if (key === 'totalTaka') found.totals.push(value);
  } else if (Array.isArray(value)) for (const item of value) pricesFor(item, key, found);
  else if (value && typeof value === 'object')
    for (const [name, item] of Object.entries(value)) pricesFor(item, name, found);
}

// A total the customer's own piece count makes from a price a tool gave, such as 3 pieces at ৳650,
// plus the totals quote_quantity returned. It is the catalogue price times a count, never a discount.
export function quotedTotalsTaka(
  toolResults: readonly unknown[],
  customerTexts: readonly string[],
): Set<number> {
  const found = { units: [] as number[], totals: [] as number[] };
  pricesFor(toolResults, '', found);
  const counts = customerTexts.flatMap(quantitiesIn);
  return new Set([
    ...found.totals,
    ...found.units.flatMap((unit) => counts.map((count) => unit * count)),
  ]);
}
