'use client';
import { ChevronDown } from 'lucide-react';
import { useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { useFormContext, useWatch } from 'react-hook-form';

import type {
  ProductFormValues,
  ProductPhotoResponse,
  ProductResponse,
} from '@dakly/contracts/products';
import { Checkbox } from '@dakly/ui/checkbox';
import { cn } from '@dakly/ui/cn';
import { Label } from '@dakly/ui/label';

import {
  addMissingCombinations,
  groupVariants,
  missingCombinations,
  rowKey,
  variantSalePriceError,
  type VariantBulkField,
  type GridOption,
  type GridVariant,
  type VariantGroup,
} from '../product-variant-grid';
import { useGridOptions } from './product-option-editor';
import { ProductVariantBulkBar } from './product-variant-bulk-bar';
import { variantTableColumns } from './product-variant-group';
import { VariantGroupRows } from './product-variant-row';
import { useUrlQuery, useUrlRouter } from '@/lib/use-url-query';

const dirty = { shouldDirty: true } as const;

function bulkPriceError(rows: GridVariant[], field: VariantBulkField, value: string) {
  if (
    field === 'priceOverridePoisha' &&
    rows.some((row) => variantSalePriceError(value, row.salePricePoisha))
  )
    return 'Regular prices must be higher than existing sale prices.';
  if (field === 'salePricePoisha') {
    for (const row of rows) {
      const error = variantSalePriceError(row.priceOverridePoisha, value);
      if (error) return error;
    }
  }
  return '';
}

function useKeySet() {
  const [keys, setKeys] = useState<Set<string>>(new Set());
  const setMany = (keys: string[], on: boolean) =>
    setKeys((current) => {
      const next = new Set(current);
      for (const key of keys) {
        if (on) next.add(key);
        else next.delete(key);
      }
      return next;
    });
  return {
    keys,
    set: (key: string, on: boolean) => setMany([key], on),
    setMany,
    replace: (next: string[]) => setKeys(new Set(next)),
  };
}

function useVariantEdits() {
  const form = useFormContext<ProductFormValues>();
  const [regularPrice, sellPrice, isStockTracked, negotiationEnabled] = useWatch({
    control: form.control,
    name: ['pricePoisha', 'compareAtPricePoisha', 'isStockTracked', 'negotiationEnabled'],
  });
  const { options, variants } = useGridOptions();
  const setVariants = (next: GridVariant[]) => form.setValue('variants', next, dirty);
  const updateRows = (indexes: number[], patch: Partial<GridVariant>) => {
    const targets = new Set(indexes);
    setVariants(
      (form.getValues('variants') ?? []).map((row, index) =>
        targets.has(index) ? { ...row, ...patch } : row,
      ),
    );
  };
  return {
    options,
    variants,
    setVariants,
    updateRows,
    setWhere: (indexes: number[], field: VariantBulkField, value: string) => {
      const rows = (form.getValues('variants') ?? []).filter((_, index) => indexes.includes(index));
      const error = bulkPriceError(rows, field, value);
      if (error) return error;
      const next = field === 'initialStock' ? Number(value.replace(/\D/g, '')) || 0 : value;
      updateRows(indexes, { [field]: next });
    },
    setPhoto: (indexes: number[], imageFileId: string | null) =>
      updateRows(indexes, { imageFileId }),
    showStock: isStockTracked !== false,
    negotiationEnabled: negotiationEnabled === true,
    productPrice: String(sellPrice || regularPrice || ''),
  };
}

function useVariantGrouping(options: GridOption[]) {
  const router = useUrlRouter();
  const address = useSearchParams();
  const requested = useUrlQuery(address?.get('groupBy') ?? '', (raw) => raw.groupBy ?? '');
  const requestedPosition = options.findIndex(({ name }) => name === requested);
  const position = options.length > 1 ? Math.max(0, requestedPosition) : -1;
  return {
    position,
    select: (name: string) => {
      const url = new URL(window.location.href);
      url.searchParams.set('groupBy', name);
      router.push(url.pathname + url.search + url.hash);
    },
  };
}

function groupKey(optionName: string | undefined, label: string) {
  return JSON.stringify([optionName, label]);
}

function useGroupExpansion(optionName: string | undefined, groups: VariantGroup[]) {
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const keyFor = (label: string) => groupKey(optionName, label);
  const isCollapsed = (label: string) => collapsed[keyFor(label)] ?? label !== groups[0]?.label;
  const setMany = (labels: string[], closed: boolean) =>
    setCollapsed((current) => ({
      ...current,
      ...Object.fromEntries(labels.map((label) => [keyFor(label), closed])),
    }));
  const allCollapsed = groups.length > 0 && groups.every(({ label }) => isCollapsed(label));
  return {
    keyFor,
    isCollapsed,
    allCollapsed,
    onToggleAll: () =>
      setMany(
        groups.map(({ label }) => label),
        !allCollapsed,
      ),
    onToggle: (label: string) => setMany([label], !isCollapsed(label)),
  };
}

function useTableRows(options: GridOption[], variants: GridVariant[], position: number) {
  const selected = useKeySet();
  const groups =
    position >= 0
      ? groupVariants(options, variants, position)
      : [{ label: '', rows: variants.map((variant, index) => ({ variant, index })) }];
  const expansion = useGroupExpansion(options[position]?.name, groups);
  const chosen = variants.flatMap((row, index) => (selected.keys.has(rowKey(row)) ? [index] : []));
  return {
    ...expansion,
    groups,
    chosen,
    selected: selected.keys,
    onSelect: selected.set,
    onSelectGroup: selected.setMany,
    onSelectAll: (checked: boolean) => selected.replace(checked ? variants.map(rowKey) : []),
  };
}

type ProductVariantTableProps = {
  product?: ProductResponse;
  stagedPhotos?: ProductPhotoResponse[];
  readOnly?: boolean;
  onRemoveAll: () => void;
};

export function ProductVariantTable({
  product,
  stagedPhotos,
  readOnly,
  onRemoveAll,
}: ProductVariantTableProps) {
  const edits = useVariantEdits();
  const { options, variants } = edits;
  const grouping = useVariantGrouping(options);
  const rows = useTableRows(options, variants, grouping.position);
  const photos = product?.photos ?? stagedPhotos ?? [];
  const savedById = new Map(product?.variants.map((item) => [item.id, item]));
  return (
    <div className="space-y-4 pt-3">
      <GroupingControl options={options} {...grouping} />
      <VariantTableGroups
        {...{ edits, rows, savedById, readOnly, product }}
        groupPosition={grouping.position}
        photos={photos}
        onRemoveAll={onRemoveAll}
      />
    </div>
  );
}

function GroupingControl(props: ReturnType<typeof useVariantGrouping> & { options: GridOption[] }) {
  const { options, position, select } = props;
  if (position < 0) return null;
  return (
    <Label className="relative inline-flex min-h-10 w-44 max-w-full items-center gap-1 rounded-md border border-variation-border bg-surface px-3 text-sm font-normal focus-within:outline-2 focus-within:outline-focus max-md:min-h-11">
      <span aria-hidden="true">Show by:</span>
      <select
        aria-label="Show by"
        className="min-h-10 min-w-0 flex-1 appearance-none bg-transparent pe-5 text-sm text-text outline-none max-md:min-h-11"
        value={options[position]?.name ?? ''}
        onChange={(event) => select(event.target.value)}
      >
        {options.map(({ name }) => (
          <option key={name}>{name}</option>
        ))}
      </select>
      <ChevronDown
        aria-hidden="true"
        className="pointer-events-none absolute end-3 size-4 text-text-muted"
      />
    </Label>
  );
}

type VariantTableGroupsProps = {
  edits: ReturnType<typeof useVariantEdits>;
  rows: ReturnType<typeof useTableRows>;
  groupPosition: number;
  savedById: Map<string, ProductResponse['variants'][number]>;
  photos: ProductResponse['photos'];
  readOnly?: boolean;
  onRemoveAll: () => void;
  product?: ProductResponse;
};

function VariantTableGroups(props: VariantTableGroupsProps) {
  const { edits, rows, groupPosition, savedById, photos, readOnly, product } = props;
  const { options, variants, showStock, productPrice, negotiationEnabled } = edits;
  const { setWhere, setVariants } = edits;
  const { chosen, selected } = rows;
  const everyRow = variants.map((_, index) => index);
  const shared = {
    options,
    groupPosition,
    savedById,
    photos,
    productPrice,
    showStock,
    negotiationEnabled,
    readOnly,
    selected,
    product,
    onPhoto: edits.setPhoto,
  };
  const allSelected = chosen.length === variants.length && variants.length > 0;
  const removeSelected = () => {
    if (allSelected) return props.onRemoveAll();
    setVariants(variants.filter((_, index) => !chosen.includes(index)));
    rows.onSelectAll(false);
  };
  return (
    <div className="flex flex-col gap-3">
      <div className="@container rounded-md border border-variation-border bg-surface">
        <TableHeader {...{ allSelected, readOnly, rows }} grouped={groupPosition >= 0} />
        {rows.groups.map((group) => (
          <VariantGroupRows
            key={rows.keyFor(group.label)}
            {...shared}
            group={group}
            collapsed={rows.isCollapsed(group.label)}
            onToggle={() => rows.onToggle(group.label)}
            onSelect={rows.onSelect}
            onSelectGroup={rows.onSelectGroup}
            onApply={edits.updateRows}
          />
        ))}
        {!variants.length && <p className="p-3 text-sm text-text-muted">No variants yet.</p>}
      </div>
      {!readOnly && (
        <ProductVariantBulkBar
          selectedCount={chosen.length}
          totalCount={variants.length}
          showStock={showStock}
          missingCount={missingCombinations(options, variants)}
          onSet={(field, value) => setWhere(chosen.length ? chosen : everyRow, field, value)}
          onRemove={removeSelected}
          onAddMissing={() => setVariants(addMissingCombinations(options, variants))}
        />
      )}
    </div>
  );
}

type TableHeaderProps = {
  allSelected: boolean;
  readOnly?: boolean;
  grouped: boolean;
  rows: ReturnType<typeof useTableRows>;
};

function TableHeader({ allSelected, readOnly, grouped, rows }: TableHeaderProps) {
  return (
    <div
      className={cn(
        'hidden min-h-13 items-center rounded-t-md bg-variation-surface px-3 text-xs text-text-muted @lg:grid',
        variantTableColumns,
      )}
    >
      {readOnly ? (
        <span />
      ) : (
        <Checkbox
          aria-label="Select all variants"
          checked={allSelected}
          onCheckedChange={(value) => rows.onSelectAll(value === true)}
        />
      )}
      <span className="col-span-2">Variants</span>
      <span>Price</span>
      <span>Cost</span>
      <span>Availability</span>
      {grouped && rows.groups.length > 0 && (
        <button
          type="button"
          aria-label={
            rows.allCollapsed ? 'Expand all variant groups' : 'Collapse all variant groups'
          }
          onClick={rows.onToggleAll}
          className="col-start-8 grid min-h-8 place-items-center rounded-md hover:bg-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus max-md:min-h-11"
        >
          <ChevronDown
            aria-hidden="true"
            className={cn('size-4', rows.allCollapsed && 'rotate-180')}
          />
        </button>
      )}
    </div>
  );
}
