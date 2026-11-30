import {
  buildProductCardElement,
  productCardElementSchema,
  productCardMaxElements,
  type ProductCardElement,
} from '@dakly/contracts/product-card';
import { isInStock } from '@dakly/contracts/product-editor-fields';

import type { ChatProduct } from '../products/products.service';

// The photo is sent before the text; a card with no photo is text only.
export type ProductCard = {
  text: string;
  // The same product drawn as a Meta card; absent when it cannot be drawn.
  element?: ProductCardElement;
  image?: { objectKey: string; contentType: string; sizeBytes: number };
};

type CardGroup = {
  index: number;
  text: string[];
  image: ProductCard['image'];
  elements: ProductCardElement[];
};

// Keep the products in order if some have no usable buttons or are past the carousel limit.
export function cardMessages(cards: ProductCard[], style: 'buttons' | 'text') {
  const groups: CardGroup[] = [];
  for (const [index, { text, image, element }] of cards.entries()) {
    const available = style === 'buttons' && index < productCardMaxElements ? element : undefined;
    const previous = groups.at(-1);
    if (available && previous?.elements.length) {
      previous.text.push(text);
      previous.elements.push(available);
    } else {
      groups.push({ index, text: [text], image, elements: available ? [available] : [] });
    }
  }
  return groups.map(({ index, text, image, elements }) => ({
    content: text.join('\n\n'),
    key: `card-${index}`,
    image,
    card: elements.length ? { elements } : undefined,
  }));
}

export function describeProductCard(
  product: ChatProduct,
  options: Pick<
    Parameters<typeof buildProductCardElement>[0],
    'onlyVariantId' | 'imageObjectKey' | 'buttonSettings'
  >,
) {
  const element = buildProductCardElement({
    productId: product.id,
    name: product.name,
    variants: product.variants.map(({ id, title, pricePoisha, available }) => ({
      id,
      title,
      pricePoisha,
      inStock: isInStock(product, available),
    })),
    ...options,
  });
  return productCardElementSchema.safeParse(element).data;
}
