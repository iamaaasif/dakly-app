import { useState } from 'react';

import type { AssistantProductReview } from '@dakly/contracts/assistant';
import { formatCount, formatMoney } from '@dakly/contracts/money';
import { Button } from '@dakly/ui/button';
import { Dialog } from '@dakly/ui/dialog';

export function SavedProductReview({ products }: { products: AssistantProductReview }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant="secondary" onClick={() => setOpen(true)}>
        View proposed changes
      </Button>
      {open && (
        <Dialog
          open
          title="Proposed product changes"
          subtitle="Values when Dakly prepared the proposal"
          onClose={() => setOpen(false)}
        >
          <ul className="divide-y divide-border">
            {products.map(({ productId, name, price, stock }) => (
              <li key={productId} className="space-y-2 py-3">
                <p className="font-medium wrap-anywhere">{name}</p>
                <dl className="space-y-1 text-sm">
                  {price && (
                    <div className="flex flex-wrap gap-x-2">
                      <dt className="text-text-muted">Price</dt>
                      <dd>
                        {formatMoney(price.before)} to {formatMoney(price.after)}
                      </dd>
                    </div>
                  )}
                  {stock && (
                    <div className="flex flex-wrap gap-x-2">
                      <dt className="text-text-muted">Stock</dt>
                      <dd>
                        {formatCount(stock.before)} to {formatCount(stock.after)}
                      </dd>
                    </div>
                  )}
                </dl>
              </li>
            ))}
          </ul>
        </Dialog>
      )}
    </>
  );
}
