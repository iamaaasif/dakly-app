import { zodResolver } from '@hookform/resolvers/zod';
import { useId, useState } from 'react';
import { useForm, useWatch, type UseFormRegisterReturn } from 'react-hook-form';

import type { AssistantProductReview } from '@dakly/contracts/assistant';
import { formatCount, formatMoney } from '@dakly/contracts/money';
import {
  bulkEditStockReasons,
  productBulkEditFormSchema,
  type ProductBulkEditFormValues,
} from '@dakly/contracts/product-bulk-edits';
import { ApiError } from '@dakly/ui/api-client';
import { Button } from '@dakly/ui/button';
import { Dialog } from '@dakly/ui/dialog';

import { useApplySavedProductReview } from '../api/ask-dakly';
import { useSessionContext } from '@/lib/session-context';

const stockReasonForm = productBulkEditFormSchema.pick({ stockReason: true });

export function SavedProductReview({ products }: { products: AssistantProductReview }) {
  const [open, setOpen] = useState(false);
  const { data } = useSessionContext();
  if (data?.currentStore?.canEditProducts !== true) return null;
  return (
    <>
      <Button variant="secondary" onClick={() => setOpen(true)}>
        View proposed changes
      </Button>
      <SavedReviewDialog open={open} products={products} onClose={() => setOpen(false)} />
    </>
  );
}

function SavedReviewDialog({
  open,
  products,
  onClose,
}: {
  open: boolean;
  products: AssistantProductReview;
  onClose: () => void;
}) {
  const apply = useApplySavedProductReview();
  const { control, register, handleSubmit } = useForm<
    Pick<ProductBulkEditFormValues, 'stockReason'>
  >({
    resolver: zodResolver(stockReasonForm),
    defaultValues: { stockReason: '' },
  });
  const reason = useWatch({ control, name: 'stockReason' });
  const hasStock = products.some(({ stock }) => stock !== undefined);
  const stale = apply.error instanceof ApiError && apply.error.code === 'PRODUCT_CHANGED';
  const disabled = apply.isPending || stale || (hasStock && !reason);

  const submit = handleSubmit(({ stockReason }) => {
    if (!disabled && !apply.isSuccess)
      apply.mutate({ rows: guardedRows(products), stockReason: stockReason || undefined });
  });

  if (!open) return null;
  return (
    <Dialog
      open
      title="Proposed product changes"
      subtitle="Values when Dakly prepared the proposal"
      closeDisabled={apply.isPending}
      onClose={onClose}
    >
      <ProposedValues products={products} />
      {apply.isSuccess ? (
        <p role="status" className="mt-4 text-sm">
          Product changes applied.
        </p>
      ) : (
        <form onSubmit={submit} className="mt-4 space-y-3">
          {hasStock && (
            <StockReasonField field={register('stockReason')} disabled={apply.isPending || stale} />
          )}
          <ApplyError error={apply.error} stale={stale} />
          <Button type="submit" disabled={disabled} loading={apply.isPending}>
            Apply
          </Button>
        </form>
      )}
    </Dialog>
  );
}

function ProposedValues({ products }: { products: AssistantProductReview }) {
  return (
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
  );
}

function StockReasonField({
  field,
  disabled,
}: {
  field: UseFormRegisterReturn;
  disabled: boolean;
}) {
  const reasonId = useId();
  return (
    <div className="space-y-1">
      <label htmlFor={reasonId} className="text-sm font-medium">
        Reason for the stock change
      </label>
      <select
        id={reasonId}
        className="block min-h-10 rounded-md border border-input-border bg-surface px-3 text-base"
        disabled={disabled}
        {...field}
      >
        <option value="">Choose a reason</option>
        {bulkEditStockReasons.map((label) => (
          <option key={label}>{label}</option>
        ))}
      </select>
    </div>
  );
}

function ApplyError({ error, stale }: { error: Error | null; stale: boolean }) {
  if (!error) return null;
  return (
    <p role="alert" className="text-sm text-danger">
      {stale
        ? 'A product changed since this proposal. Ask Dakly for a new proposal.'
        : error.message}
    </p>
  );
}

function guardedRows(products: AssistantProductReview) {
  return products.map(({ productId, version, price, stock }) => ({
    productId,
    expectedVersion: version,
    ...(price && { pricePoisha: price.after }),
    ...(stock && {
      stock: stock.after,
      expectedStock: { variantId: stock.variantId, onHand: stock.before, reserved: stock.reserved },
    }),
  }));
}
