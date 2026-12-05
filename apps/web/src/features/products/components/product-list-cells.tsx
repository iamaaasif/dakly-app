import Link from 'next/link';

import { formatMoney } from '@dakly/contracts/money';
import type { ProductListItem, ProductResponse } from '@dakly/contracts/products';
import { Badge } from '@dakly/ui/badge';
import { cn } from '@dakly/ui/cn';

import { firstVariantProfitPercent, productPriceRange } from '../product-prices';
import { ProductThumbnail } from './product-thumbnail';

type ProductPartProps = { product: ProductListItem };

export function ProductVisibility({ product }: ProductPartProps) {
  const active = product.status === 'active';
  return (
    <Badge variant={active ? 'success' : 'neutral'} className="rounded-full px-2.5">
      {active ? 'Active' : 'Draft'}
    </Badge>
  );
}

export function ProductIdentity({ product }: ProductPartProps) {
  const subtitle = [product.category, product.code].filter(Boolean).join(' · ');
  return (
    <Link
      href={`/products/${product.id}`}
      aria-label={product.name}
      className="flex min-w-0 items-center gap-3"
    >
      <ProductThumbnail product={product} />
      <div className="min-w-0">
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1 font-semibold text-text">
          <span className="break-words">{product.name}</span>
          {product.source === 'chat' ? (
            <Badge variant="info" size="sm" className="rounded-sm whitespace-nowrap">
              Found in chats
            </Badge>
          ) : null}
        </p>
        {subtitle ? <p className="text-xs break-words text-text-muted">{subtitle}</p> : null}
      </div>
    </Link>
  );
}

export function ProductPrice({ product }: ProductPartProps) {
  const price = productPriceRange(product);
  if (!price) return <span className="font-semibold text-danger">No price</span>;
  const profit = firstVariantProfitPercent(product);
  return (
    <div className="space-y-0.5 tabular-nums">
      <p className="font-semibold text-text">{price}</p>
      {product.compareAtPricePoisha !== null ? (
        <del className="block text-xs text-text-muted">
          {formatMoney(product.compareAtPricePoisha)}
        </del>
      ) : null}
      {profit ? <p className="text-xs font-medium text-success">{profit}</p> : null}
    </div>
  );
}

// A product with no options has one default variant, which the design shows as "Stock N".
function stockChipName(product: ProductListItem, variant: ProductResponse['variants'][number]) {
  return product.variants.length === 1 && variant.isDefault ? 'Stock' : variant.title;
}

function stockTone(variant: ProductResponse['variants'][number]) {
  if (variant.available <= 0) return 'bg-danger-soft text-danger';
  const low = variant.lowStockThreshold !== null && variant.available <= variant.lowStockThreshold;
  return low ? 'bg-warning-soft text-warning' : 'bg-neutral-soft text-text';
}

export function ProductStock({
  product,
  onAdjust,
}: ProductPartProps & { onAdjust?: (variantId: string) => void }) {
  const waiting = product.waitingToConfirmCount;
  const chipClass =
    'inline-flex min-h-6 max-w-full items-center rounded-sm px-2 text-xs font-medium wrap-anywhere tabular-nums';
  return (
    <div className="space-y-1.5">
      {product.isStockTracked ? (
        <div className="flex flex-wrap items-center gap-1.5">
          {product.variants.map((variant) => {
            const label = `${stockChipName(product, variant)} ${variant.available}`;
            return onAdjust ? (
              <button
                key={variant.id}
                type="button"
                data-adjust-variant={variant.id}
                className={cn(
                  chipClass,
                  stockTone(variant),
                  'relative hover:opacity-80 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus max-md:after:absolute max-md:after:-inset-x-2 max-md:after:-inset-y-3',
                )}
                aria-label={`Adjust stock for ${product.name}, ${variant.title}`}
                onClick={() => onAdjust(variant.id)}
              >
                {label}
              </button>
            ) : (
              <span key={variant.id} className={cn(chipClass, stockTone(variant))}>
                {label}
              </span>
            );
          })}
        </div>
      ) : (
        <p className="text-sm text-text-muted">Not tracked</p>
      )}
      {waiting > 0 ? (
        <p className="text-xs text-text-muted tabular-nums">{waiting} waiting to confirm</p>
      ) : null}
    </div>
  );
}
