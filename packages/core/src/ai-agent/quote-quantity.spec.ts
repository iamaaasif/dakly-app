import { describe, expect, it } from 'vitest';

import type { ChatProduct } from '../products/products.service';
import { quoteQuantity } from './quote-quantity';

const variant = (id: string, title: string, available: number) => ({
  id,
  title,
  isDefault: false,
  pricePoisha: 65_000,
  available,
  photoUrl: null,
  photoFileId: null,
});
const polo: ChatProduct = {
  id: 'a1b2c3d4-0000-4000-8000-000000000001',
  name: 'পোলো শার্ট',
  isStockTracked: true,
  stockStatus: 'in_stock',
  description: 'কটন পোলো শার্ট',
  category: 'ছেলেদের পোশাক',
  photos: [],
  variants: [variant('m', 'M', 10), variant('l', 'L', 9), variant('xl', 'XL', 0)],
};
const [medium, , extraLarge] = polo.variants;

describe('quoteQuantity', () => {
  it('multiplies the catalogue price and holds out delivery', () => {
    expect(quoteQuantity(polo, medium!.id, 3)).toEqual({
      title: 'M',
      quantity: 3,
      unitPriceTaka: 650,
      totalTaka: 1950,
    });
  });

  it('refuses a sold-out size', () => {
    expect(quoteQuantity(polo, extraLarge!.id, 1)).toEqual({ error: 'VARIANT_OUT_OF_STOCK' });
  });

  it('refuses more pieces than the shop has and says how many are left', () => {
    expect(quoteQuantity(polo, medium!.id, 11)).toEqual({
      error: 'NOT_ENOUGH_STOCK',
      available: 10,
    });
  });

  it('refuses a size the product does not have', () => {
    expect(quoteQuantity(polo, crypto.randomUUID(), 2)).toEqual({
      error: 'PRODUCT_VARIANT_NOT_FOUND',
    });
  });
});
