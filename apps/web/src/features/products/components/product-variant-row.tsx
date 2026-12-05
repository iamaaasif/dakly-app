import { Pencil } from 'lucide-react';
import { useState } from 'react';
import { useFormState, useWatch } from 'react-hook-form';

import { formatMoney } from '@dakly/contracts/money';
import {
  takaInput,
  type ProductFormValues,
  type ProductPhotoResponse,
  type ProductResponse,
  type ProductVariantResponse,
} from '@dakly/contracts/products';
import { Button } from '@dakly/ui/button';
import { Checkbox } from '@dakly/ui/checkbox';
import { cn } from '@dakly/ui/cn';
import { Input } from '@dakly/ui/input';

import {
  availableStock,
  rowKey,
  variantLabel,
  type GridOption,
  type GridVariant,
  variantPriceNotice,
  type PriceNotice,
} from '../product-variant-grid';
import { VariantEditDialog } from './product-variant-edit-dialog';
import { VariantAmountInput } from './product-variant-fields';
import {
  VariantGroupHeader,
  VariantPhoto,
  variantTableColumns,
  type VariantGroupHeaderProps,
} from './product-variant-group';
import { ProductVariantPhotos, VariantPhotoPopover } from './product-variant-photo-pick';

type VariantGroupRowsProps = VariantGroupHeaderProps & {
  onApply: (indexes: number[], patch: Partial<GridVariant>) => void;
  options: GridOption[];
  groupPosition: number;
  product?: ProductResponse;
  productPrice: string;
  negotiationEnabled: boolean;
  onSelect: (key: string, checked: boolean) => void;
};

export function VariantGroupRows(props: VariantGroupRowsProps) {
  const { group, collapsed } = props;
  const grouped = props.groupPosition >= 0;
  const [opened, setOpened] = useState(!collapsed);
  if (!collapsed && !opened) setOpened(true);
  return (
    <section aria-label={grouped ? `${group.label} variants` : 'Variants'}>
      {grouped ? <VariantGroupHeader {...props} /> : null}
      <div
        inert={collapsed}
        className={cn(
          'grid transition-[grid-template-rows] duration-200 ease-out motion-reduce:transition-none',
          collapsed ? 'grid-rows-[0fr]' : 'grid-rows-[1fr]',
        )}
      >
        <div className="overflow-hidden">
          {opened || !collapsed ? <VariantRows {...props} /> : null}
        </div>
      </div>
    </section>
  );
}

function VariantRows(props: VariantGroupRowsProps) {
  const { group, options, product, savedById, productPrice, showStock, readOnly, selected } = props;
  return (
    <ul className="relative">
      {group.rows.map(({ variant, index }) => {
        const key = rowKey(variant);
        return (
          <VariantTableRow
            key={key}
            {...{ index, variant, product, productPrice, showStock, readOnly }}
            label={variantLabel(variant, options)}
            detailLabel={
              props.groupPosition >= 0 ? variantLabel(variant, options, props.groupPosition) : ''
            }
            saved={savedById.get(variant.id ?? '')}
            photos={props.photos}
            negotiationEnabled={props.negotiationEnabled}
            selected={selected.has(key)}
            onSelect={(checked) => props.onSelect(key, checked)}
            onApply={(patch) => props.onApply([index], patch)}
          />
        );
      })}
    </ul>
  );
}

type VariantTableRowProps = {
  index: number;
  variant: GridVariant;
  label: string;
  detailLabel: string;
  saved?: ProductVariantResponse;
  product?: ProductResponse;
  photos: ProductPhotoResponse[];
  productPrice: string;
  showStock: boolean;
  negotiationEnabled: boolean;
  selected: boolean;
  readOnly?: boolean;
  onSelect: (checked: boolean) => void;
  onApply: (patch: Partial<GridVariant>) => void;
};

function VariantTableRow(props: VariantTableRowProps) {
  const { index, variant, label, detailLabel, saved, productPrice, showStock, readOnly, selected } =
    props;
  const picked = useWatch<ProductFormValues>({ name: `variants.${index}.imageFileId` });
  const image =
    picked === undefined ? saved?.photos[0] : props.photos.find(({ id }) => id === picked);
  const pieces = availableStock(variant, saved?.reserved);
  const stock = showStock ? `${pieces} pcs` : 'Always available';
  const notice = variantPriceNotice(variant, props.negotiationEnabled);
  return (
    <li
      data-nested={Boolean(detailLabel)}
      className={cn(
        'group/variant relative grid min-h-12 items-center px-3 py-2',
        detailLabel &&
          '@lg:before:absolute @lg:before:inset-y-0 @lg:before:start-5 @lg:before:border-s @lg:before:border-variation-border @lg:after:absolute @lg:after:start-5 @lg:after:top-7 @lg:after:w-3 @lg:after:border-t @lg:after:border-variation-border @lg:last:before:bottom-auto @lg:last:before:h-7',
        variantTableColumns,
      )}
    >
      {readOnly ? (
        <span />
      ) : (
        <Checkbox
          aria-label={`Select ${label}`}
          className="@lg:group-data-[nested=true]/variant:ms-5"
          checked={selected}
          onCheckedChange={(value) => props.onSelect(value === true)}
        />
      )}
      <div className="@lg:group-data-[nested=true]/variant:translate-x-4">
        <VariantPhotoControl image={image} {...props} />
      </div>
      <RowSummary
        {...{ index, label, detailLabel, stock, notice }}
        price={sellingPrice(variant, productPrice)}
        code={variant.sku || variant.barcode}
      />
      <VariantTableValues {...{ variant, label, productPrice, showStock, pieces }} />
      {readOnly ? null : <VariantEditControl {...props} />}
    </li>
  );
}

function VariantTableValues({
  variant,
  label,
  productPrice,
  showStock,
  pieces,
}: Pick<VariantTableRowProps, 'variant' | 'label' | 'productPrice' | 'showStock'> & {
  pieces: number;
}) {
  return (
    <>
      <div className="hidden @lg:col-start-4 @lg:row-start-1 @lg:block">
        <VariantAmountInput
          readOnly
          tabIndex={-1}
          aria-label={`Price for ${label}`}
          value={variant.salePricePoisha || variant.priceOverridePoisha || ''}
          placeholder={productPrice || '—'}
          className={summaryCell}
        />
        {variant.salePricePoisha && variant.priceOverridePoisha && (
          <del className="ps-1 text-xs text-text-muted tabular-nums">
            {formatVariantAmount(variant.priceOverridePoisha)}
          </del>
        )}
      </div>
      <div className="hidden @lg:col-start-5 @lg:row-start-1 @lg:block">
        <VariantAmountInput
          readOnly
          tabIndex={-1}
          aria-label={`Cost for ${label}`}
          value={variant.costPoisha ?? ''}
          placeholder="—"
          className={summaryCell}
        />
      </div>
      <Input
        readOnly
        tabIndex={-1}
        aria-label={`Available stock for ${label}`}
        value={showStock ? pieces : 'Always available'}
        className={cn(summaryCell, 'hidden @lg:col-start-6 @lg:row-start-1 @lg:block')}
      />
    </>
  );
}

function VariantEditControl({
  variant,
  label,
  productPrice,
  showStock,
  saved,
  negotiationEnabled,
  onApply,
}: VariantTableRowProps) {
  const [editing, setEditing] = useState(false);
  return (
    <>
      <Button
        variant="secondary"
        className="col-start-4 row-start-1 border-variation-border px-0 @lg:col-start-7"
        aria-label={`Edit variant ${label}`}
        aria-haspopup="dialog"
        onClick={() => setEditing(true)}
      >
        <Pencil size={16} aria-hidden="true" />
      </Button>

      {editing && (
        <VariantEditDialog
          title={`Edit ${label}`}
          {...{ variant, productPrice, showStock }}
          reserved={saved?.reserved}
          negotiationEnabled={negotiationEnabled}
          onApply={onApply}
          onClose={() => setEditing(false)}
        />
      )}
    </>
  );
}

const summaryCell =
  'min-h-9 max-md:min-h-11 cursor-default border-variation-border bg-variation-surface px-2 py-1 text-sm tabular-nums';

function VariantPhotoControl({
  image,
  index,
  label,
  product,
  photos,
  saved,
  readOnly,
}: Pick<VariantTableRowProps, 'index' | 'label' | 'product' | 'photos' | 'saved' | 'readOnly'> & {
  image?: ProductPhotoResponse;
}) {
  const photo = <VariantPhoto image={image} label={label} />;
  if (readOnly) return photo;
  const trigger = (
    <button
      type="button"
      aria-label={`Choose photo for ${label}`}
      className="rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
    >
      {photo}
    </button>
  );
  return (
    <VariantPhotoPopover {...{ label, trigger }}>
      <ProductVariantPhotos {...{ index, label, product, photos, saved }} />
    </VariantPhotoPopover>
  );
}

function sellingPrice(variant: GridVariant, fallback: string) {
  return variant.salePricePoisha || variant.priceOverridePoisha || fallback;
}

function formatVariantAmount(amount: string) {
  const result = takaInput.safeParse(amount);
  return result.success ? formatMoney(result.data) : amount;
}

function RowSummary(
  props: Pick<VariantTableRowProps, 'index' | 'label' | 'detailLabel'> & {
    stock: string;
    price: string;
    notice: PriceNotice | null;
    code?: string | null;
  },
) {
  const { index, label, detailLabel, stock, price, notice, code } = props;
  const { errors } = useFormState<ProductFormValues>({ name: `variants.${index}` });
  const paid = takaInput.safeParse(price);
  const summary = `${paid.success ? formatMoney(paid.data) : 'No price'} · ${stock}`;
  return (
    <div className="min-w-0 group-data-[nested=true]/variant:ps-1 @lg:group-data-[nested=true]/variant:ps-5">
      <span className="block text-sm font-medium wrap-anywhere">{detailLabel || label}</span>
      <span className="block truncate text-xs text-text-muted @lg:hidden">{summary}</span>
      {code && <span className="block truncate text-xs text-text-muted">{code}</span>}
      {notice && (
        <p
          role={notice.tone === 'danger' ? 'alert' : 'status'}
          className={cn('text-xs', notice.tone === 'danger' ? 'text-danger' : 'text-warning')}
        >
          {notice.text}
        </p>
      )}
      {errors.variants?.[index] && <p className="text-xs text-danger">Check fields</p>}
    </div>
  );
}
