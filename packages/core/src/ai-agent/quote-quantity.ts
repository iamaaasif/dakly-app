import { isInStock } from '@dakly/contracts/product-editor-fields';

import type { ChatProduct } from '../products/products.service';

// The total is worked out here so the model never multiplies: the unit price is the catalogue
// price, so a quantity quote can never be a discount.
export function quoteQuantity(product: ChatProduct, variantId: string, quantity: number): object {
  const variant = product.variants.find(({ id }) => id === variantId);
  if (!variant) return { error: 'PRODUCT_VARIANT_NOT_FOUND' };
  if (!isInStock(product, variant.available)) return { error: 'VARIANT_OUT_OF_STOCK' };
  if (product.isStockTracked && variant.available < quantity)
    return { error: 'NOT_ENOUGH_STOCK', available: variant.available };
  return {
    title: variant.title,
    quantity,
    unitPriceTaka: variant.pricePoisha / 100,
    totalTaka: (variant.pricePoisha * quantity) / 100,
  };
}
