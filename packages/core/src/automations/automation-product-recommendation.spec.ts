import { expect, it } from 'vitest';

import { recommendationName } from './automation-product-recommendation';

it('recommends a different active product in the purchased category with available stock', () => {
  const product = {
    id: 'bought',
    name: 'Bought',
    categoryId: 'category',
    status: 'active' as const,
    isStockTracked: true,
    stockStatus: 'in_stock' as const,
    variants: [{ available: 1 }],
  };
  expect(
    recommendationName(product, [
      product,
      { ...product, id: 'hidden', status: 'hidden' },
      { ...product, id: 'sold-out', variants: [{ available: 0 }] },
      { ...product, id: 'untracked-out', isStockTracked: false, stockStatus: 'out_of_stock' },
      { ...product, id: 'other', categoryId: 'different' },
      { ...product, id: 'link', name: 'https://example.com' },
      { ...product, id: 'inline-link', name: 'Top:https://example.com' },
      { ...product, id: 'bare-link', name: 'www.example.com' },
      { ...product, id: 'price', name: 'Kurti ৳100' },
      { ...product, id: 'available', name: 'Blue kurti' },
    ]),
  ).toBe('Blue kurti');
  expect(recommendationName({ ...product, categoryId: null }, [product])).toBeUndefined();
  expect(
    recommendationName(product, [
      {
        ...product,
        id: 'untracked-in',
        name: 'Printed scarf',
        isStockTracked: false,
        variants: [{ available: 0 }],
      },
    ]),
  ).toBe('Printed scarf');
});
