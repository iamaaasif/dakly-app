'use client';
import { RefreshCw } from 'lucide-react';
import { useRef, useState } from 'react';
import { useFormContext } from 'react-hook-form';

import type {
  ProductFormValues,
  ProductPhotoResponse,
  ProductResponse,
} from '@dakly/contracts/products';
import { FormField } from '@dakly/ui/form-field';
import { Input } from '@dakly/ui/input';

import { availableStock } from '../product-variant-grid';
import { ProductInputField } from './product-input-field';
import { ProductOptionEditor, useGridOptions } from './product-option-editor';
import { ProductTrackStock } from './product-track-stock';
import { ProductVariantTable } from './product-variant-table';
import { ProductWarnAtField } from './product-warn-at-field';
import { RemoveVariationsDialog } from './remove-variations-dialog';

type ProductVariantsCardProps = {
  product?: ProductResponse;
  stagedPhotos?: ProductPhotoResponse[];
  readOnly?: boolean;
  onOptionDraftChange: (editing: boolean) => void;
};

export function ProductVariantsCard({
  product,
  stagedPhotos,
  readOnly,
  onOptionDraftChange,
}: ProductVariantsCardProps) {
  const form = useFormContext<ProductFormValues>();
  const { options, clearOptions } = useGridOptions();
  const [removal, setRemoval] = useState<{ afterConfirm?: () => void } | null>(null);
  const onRemoveAll = (afterConfirm?: () => void) => setRemoval({ afterConfirm });
  const errors = form.formState.errors.variants;
  const error = errors?.message ?? errors?.root?.message;
  return (
    <div className="space-y-4">
      <h2 className="text-base font-semibold text-text">Variations</h2>
      <fieldset disabled={readOnly} className="min-w-0">
        <ProductOptionEditor
          product={product}
          onDraftChange={onOptionDraftChange}
          onRemoveAll={onRemoveAll}
        />
      </fieldset>
      {options.length ? (
        <ProductVariantTable
          {...{ product, readOnly, stagedPhotos }}
          onRemoveAll={() => onRemoveAll()}
        />
      ) : null}
      {removal && options.length && !readOnly ? (
        <RemoveVariationsDialog
          onClose={() => setRemoval(null)}
          onRemove={() => {
            clearOptions();
            removal.afterConfirm?.();
            setRemoval(null);
          }}
        />
      ) : null}
      {error ? (
        <p role="alert" className="text-danger">
          {error}
        </p>
      ) : null}
    </div>
  );
}

export function ProductInventory({ product }: { product?: ProductResponse }) {
  const form = useFormContext<ProductFormValues>();
  const tracked = form.watch('isStockTracked');
  const hasOptions = Boolean(form.watch('options')?.length);
  return (
    <>
      <ProductTrackStock />
      <div className="grid gap-4 sm:grid-cols-2">
        {tracked && !hasOptions ? <ProductStockField product={product} /> : null}
        {tracked ? <ProductWarnAtField /> : null}
        {hasOptions ? null : (
          <>
            <ProductSkuField />
            <ProductInputField name="barcode" label="Barcode" placeholder="e.g. 8901234567890" />
          </>
        )}
      </div>
    </>
  );
}

function ProductStockField({ product }: { product?: ProductResponse }) {
  const { watch, setValue } = useFormContext<ProductFormValues>();
  const [id, initialStock] = watch(['variants.0.id', 'variants.0.initialStock']);
  const reserved = product?.variants.find((variant) => variant.id === id)?.reserved ?? 0;
  return (
    <FormField
      name="variants.0.initialStock"
      label="Available stock"
      hint="Enter the quantity available for sale."
    >
      {(control) => (
        <Input
          {...control}
          inputMode="numeric"
          value={String(availableStock({ initialStock }, reserved))}
          onChange={(event) => {
            const available = Number(event.target.value.replace(/\D/g, ''));
            setValue('variants.0.initialStock', available + reserved, { shouldDirty: true });
          }}
        />
      )}
    </FormField>
  );
}

function ProductSkuField() {
  const form = useFormContext<ProductFormValues>();
  const input = useRef<HTMLInputElement | null>(null);
  const { ref, ...registered } = form.register('variants.0.sku');
  function handleGenerate() {
    const code = crypto.randomUUID().slice(0, 12).replace('-', '').toUpperCase();
    form.setValue('variants.0.sku', `SKU-${code}`, { shouldDirty: true, shouldValidate: true });
    // The code is selected so one more key press replaces it.
    requestAnimationFrame(() => {
      input.current?.focus();
      input.current?.select();
    });
  }
  return (
    <FormField
      name="variants.0.sku"
      label="SKU (stock keeping unit)"
      action={
        <button
          type="button"
          onClick={handleGenerate}
          className="inline-flex min-h-8 items-center gap-1 rounded-md px-1 text-sm font-medium text-action hover:text-action-hover focus-visible:outline-2 focus-visible:outline-focus max-md:min-h-11"
        >
          <RefreshCw aria-hidden="true" size={14} strokeWidth={1.75} />
          Generate
        </button>
      }
    >
      {(control) => (
        <Input
          {...control}
          {...registered}
          ref={(element) => {
            ref(element);
            input.current = element;
          }}
          placeholder="e.g. UT-PJ-01"
        />
      )}
    </FormField>
  );
}
