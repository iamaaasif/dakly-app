import type { RefinementCtx } from 'zod';

type VariantPricing = {
  id?: string;
  optionValues: Record<string, string>;
  priceOverridePoisha: number | null;
  salePricePoisha?: number | null;
};
type VariantProduct = {
  options: { name: string; values: string[] }[];
  variants: VariantPricing[];
};

export function validateVariants(product: VariantProduct, context: RefinementCtx) {
  product.variants.forEach(({ salePricePoisha, priceOverridePoisha }, index) => {
    if (
      salePricePoisha != null &&
      (priceOverridePoisha === null || salePricePoisha >= priceOverridePoisha)
    )
      context.addIssue({
        code: 'custom',
        path: ['variants', index, 'salePricePoisha'],
        message: 'Enter a sale price below the regular price.',
      });
  });
  validateVariantCombinations(product, context);
}

function validateVariantCombinations(product: VariantProduct, context: RefinementCtx) {
  const names = product.options.map((option) => option.name);
  const combinations = product.variants.map((variant) =>
    JSON.stringify(names.map((name) => variant.optionValues[name])),
  );
  const invalidVariant = product.variants.some(
    (variant) =>
      Object.keys(variant.optionValues).length !== names.length ||
      product.options.some((option) => !option.values.includes(variant.optionValues[option.name]!)),
  );
  const ids = product.variants.flatMap((variant) => (variant.id ? [variant.id] : []));
  if (
    new Set(names).size !== names.length ||
    invalidVariant ||
    new Set(combinations).size !== combinations.length ||
    new Set(ids).size !== ids.length ||
    (names.length > 0 && product.variants.length === 0) ||
    (names.length === 0 && product.variants.length > 1)
  )
    context.addIssue({
      code: 'custom',
      path: ['variants'],
      message: 'Each size or option combination must be different',
    });
}
