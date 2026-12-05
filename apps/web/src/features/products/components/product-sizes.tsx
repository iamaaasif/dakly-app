import { Trash2 } from 'lucide-react';
import { useFormContext, type UseFormReturn } from 'react-hook-form';

import type { ProductFormValues } from '@dakly/contracts/products';
import { Button } from '@dakly/ui/button';
import { Input } from '@dakly/ui/input';

const PRESETS = [
  { label: 'S, M, L, XL', sizes: ['S', 'M', 'L', 'XL'] },
  { label: 'M, L, XL', sizes: ['M', 'L', 'XL'] },
  { label: 'One size', sizes: ['One size'] },
] as const;

type ProductSizesProps = {
  onAddOption: () => void;
};

export function ProductSizes({ onAddOption }: ProductSizesProps) {
  const form = useFormContext<ProductFormValues>();
  const options = form.watch('options') ?? [];
  const sizes = options[0]?.name.toLowerCase() === 'size' ? options[0].values : [];

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-text">Sizes and stock</h3>
        <div className="flex flex-wrap items-center gap-1.5">
          {PRESETS.map((p) => (
            <button
              key={p.label}
              type="button"
              onClick={() => applySizesPreset(form, p.sizes)}
              className="inline-flex items-center rounded-full border border-border bg-surface px-2.5 py-0.5 text-xs font-medium text-text-muted transition-colors hover:border-primary hover:text-primary focus-visible:outline-2 focus-visible:outline-focus max-md:min-h-11"
            >
              {p.label}
            </button>
          ))}
        </div>
      </div>
      {sizes.map((size, index) => (
        <ProductSizeRow
          key={index}
          index={index}
          size={size}
          onUpdate={(i, name) => updateSizeName(form, i, name)}
          onRemove={(i) => removeSizeRow(form, sizes, i)}
        />
      ))}
      <div className="flex flex-wrap items-center gap-3 pt-1">
        <Button
          type="button"
          variant="secondary"
          className="h-8 px-2.5 text-xs text-primary"
          onClick={() => addSizeRow(form, sizes)}
        >
          <span aria-hidden="true">+ </span>Add size
        </Button>
        <Button
          type="button"
          variant="secondary"
          className="h-8 px-2.5 text-xs"
          onClick={onAddOption}
        >
          Add option
        </Button>
      </div>
    </div>
  );
}

// The cost field above the sizes edits the first variant, so new sizes start with the same cost.
function newSizeVariant(form: UseFormReturn<ProductFormValues>, size: string) {
  return {
    optionValues: { 0: size },
    sku: null,
    priceOverridePoisha: '',
    costPoisha: form.getValues('variants.0.costPoisha') ?? '',
    initialStock: 0,
  };
}

function applySizesPreset(form: UseFormReturn<ProductFormValues>, presetSizes: readonly string[]) {
  const list = [...presetSizes];
  form.setValue('options', [{ name: 'Size', values: list }], { shouldDirty: true });
  const first = form.getValues('variants.0');
  form.setValue(
    'variants',
    list.map((size, index) => ({
      ...newSizeVariant(form, size),
      sku: index === 0 ? (first?.sku ?? null) : null,
    })),
    { shouldDirty: true },
  );
}

function addSizeRow(form: UseFormReturn<ProductFormValues>, sizes: string[]) {
  const list = sizes.length ? [...sizes, ''] : [''];
  form.setValue('options', [{ name: 'Size', values: list }], { shouldDirty: true });
  const current = form.getValues('variants') ?? [];
  const added = newSizeVariant(form, '');
  if (sizes.length === 0) {
    // The plain product variant becomes the first size, so its cost and code stay.
    form.setValue('variants', [{ ...current[0], ...added, sku: current[0]?.sku ?? null }], {
      shouldDirty: true,
    });
    return;
  }
  form.setValue('variants', [...current, added], { shouldDirty: true });
}

function removeSizeRow(form: UseFormReturn<ProductFormValues>, sizes: string[], index: number) {
  const remaining = sizes.filter((_, i) => i !== index);
  const current = form.getValues('variants') ?? [];
  const kept = current[0];
  const updated = current.filter((_, i) => i !== index);
  form.setValue('options', remaining.length ? [{ name: 'Size', values: remaining }] : [], {
    shouldDirty: true,
  });
  form.setValue(
    'variants',
    remaining.length
      ? updated
      : [
          {
            optionValues: {},
            sku: kept?.sku ?? null,
            priceOverridePoisha: '',
            costPoisha: kept?.costPoisha ?? '',
            initialStock: 0,
          },
        ],
    { shouldDirty: true },
  );
}

function updateSizeName(form: UseFormReturn<ProductFormValues>, index: number, name: string) {
  const options = form.getValues('options') ?? [];
  const list = [...(options[0]?.values ?? [])];
  list[index] = name;
  form.setValue('options', [{ name: 'Size', values: list }], { shouldDirty: true });
  const current = form.getValues('variants') ?? [];
  if (current[index]) {
    const updated = [...current];
    updated[index] = {
      ...updated[index]!,
      optionValues: { ...updated[index]!.optionValues, 0: name },
    };
    form.setValue('variants', updated, { shouldDirty: true });
  }
}

type ProductSizeRowProps = {
  index: number;
  size: string;
  onUpdate: (index: number, name: string) => void;
  onRemove: (index: number) => void;
};

function ProductSizeRow({ index, size, onUpdate, onRemove }: ProductSizeRowProps) {
  const form = useFormContext<ProductFormValues>();
  return (
    <div className="flex items-center gap-2">
      <Input
        placeholder="Size"
        value={size}
        aria-label={`Size ${index + 1}`}
        onChange={(event) => onUpdate(index, event.target.value)}
        className="flex-1"
      />
      <Input
        type="number"
        min="0"
        placeholder="0"
        aria-label={`Stock for size ${size || index + 1}`}
        className="w-20 text-center"
        {...form.register(`variants.${index}.initialStock`, {
          setValueAs: (value: string) => (value === '' ? 0 : Number(value)),
        })}
      />
      <button
        type="button"
        aria-label={`Delete size ${size || index + 1}`}
        onClick={() => onRemove(index)}
        className="rounded-md p-1.5 text-text-muted hover:bg-surface-muted hover:text-danger focus:outline-none focus-visible:ring-2 focus-visible:ring-focus max-md:p-3"
      >
        <Trash2 className="size-4" aria-hidden="true" />
      </button>
    </div>
  );
}
