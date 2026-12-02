import { buildProductCardElement, type ProductCardButtons } from '@dakly/contracts/product-card';
import type { ProductResponse } from '@dakly/contracts/products';

import { ProductCardPreview } from '@/components/product-card-preview';

type ProductChatPreviewProps = { product: ProductResponse; buttonSettings?: ProductCardButtons };

// Same builder as the AI's product card, so this preview cannot differ from what a customer gets.
export function ProductChatPreview({ product, buttonSettings }: ProductChatPreviewProps) {
  const card = buildProductCardElement({
    productId: product.id,
    name: product.name,
    buttonSettings,
    variants: product.variants.map((variant) => ({
      id: variant.id,
      title: variant.title,
      pricePoisha: variant.pricePoisha,
      inStock: product.isStockTracked
        ? variant.available > 0
        : product.stockStatus !== 'out_of_stock',
    })),
  });
  return (
    <ProductCardPreview
      name={product.name}
      card={card}
      photoUrl={product.photos[0]?.url}
      note={
        product.status === 'hidden'
          ? 'This is how your draft will look in chat once it is active.'
          : 'Dakly sends this card with the same name, price and photo. Sold-out sizes are never offered.'
      }
    />
  );
}
