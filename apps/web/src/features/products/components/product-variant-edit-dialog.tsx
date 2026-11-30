import { useContext, useId, useState, type KeyboardEvent, type ReactNode } from 'react';

import { formatMoney } from '@dakly/contracts/money';
import { MAX_STOCK_QUANTITY, takaInput } from '@dakly/contracts/products';
import { Button } from '@dakly/ui/button';
import { Dialog } from '@dakly/ui/dialog';
import { Input } from '@dakly/ui/input';
import { Label } from '@dakly/ui/label';

import {
  availableStock,
  variantPriceNotice,
  variantSalePriceError,
  type GridVariant,
} from '../product-variant-grid';
import { VariantAmountInput } from './product-variant-fields';
import { SessionInteraction } from '@/components/session-interaction';

type VariantEditDialogProps = {
  title: string;
  productPrice: string;
  variant: GridVariant;
  showStock?: boolean;
  reserved?: number;
  negotiationEnabled: boolean;
  onApply: (patch: Partial<GridVariant>) => void;
  onClose: () => void;
};

type DraftField = 'priceOverridePoisha' | 'salePricePoisha' | 'costPoisha' | 'sku' | 'barcode';

function variantDraftDefaults(variant: GridVariant) {
  return {
    priceOverridePoisha: variant.priceOverridePoisha ?? '',
    salePricePoisha: variant.salePricePoisha ?? '',
    costPoisha: variant.costPoisha ?? '',
    sku: variant.sku ?? '',
    barcode: variant.barcode ?? '',
  };
}

function useVariantDraft(props: VariantEditDialogProps) {
  const { variant, reserved = 0, showStock, onApply, onClose } = props;
  const [draft, setDraft] = useState<Partial<Record<DraftField, string>>>({});
  const stock = availableStock(variant, reserved);
  const [stockInput, setStockInput] = useState(String(stock));
  const [attempted, setAttempted] = useState(false);
  const values = { ...variantDraftDefaults(variant), ...draft };
  const notice = variantPriceNotice(values, props.negotiationEnabled);
  const stockChanged = showStock && stockInput !== String(stock);
  const errors = {
    price: validatePrice(values.priceOverridePoisha, notice),
    sale: variantSalePriceError(values.priceOverridePoisha, values.salePricePoisha),
    cost: validateCost(values.costPoisha),
    stock: stockChanged ? validateStock(stockInput, reserved) : '',
  };
  const apply = () => {
    setAttempted(true);
    if (Object.values(errors).some(Boolean)) return;
    const patch: Partial<GridVariant> = { ...draft };
    if (stockChanged && Number(stockInput) !== stock)
      patch.initialStock = Number(stockInput) + reserved;
    if (Object.keys(patch).length) onApply(patch);
    onClose();
  };
  return {
    values,
    notice,
    apply,
    stockInput,
    errors: attempted ? errors : undefined,
    set: (field: DraftField, value: string) =>
      setDraft((previous) => ({ ...previous, [field]: value })),
    setStock: setStockInput,
  };
}

type VariantDraft = ReturnType<typeof useVariantDraft>;

export function VariantEditDialog(props: VariantEditDialogProps) {
  const { title, productPrice, showStock, onClose } = props;
  const suspended = useContext(SessionInteraction);
  const draft = useVariantDraft(props);
  const applyOnEnter = (event: KeyboardEvent<HTMLDivElement>) => {
    if (
      event.key !== 'Enter' ||
      event.nativeEvent.isComposing ||
      !(event.target instanceof HTMLInputElement)
    )
      return;
    event.preventDefault();
    draft.apply();
  };
  return (
    <Dialog
      open
      suspended={suspended}
      title={title}
      className="max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-xl p-5 shadow-overlay sm:p-6"
      onClose={onClose}
    >
      <div className="space-y-5" onKeyDown={applyOnEnter}>
        <VariantPricingFields draft={draft} productPrice={productPrice} />
        <VariantInventoryFields draft={draft} showStock={showStock} />
        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-border pt-4">
          <p className="me-auto text-xs text-text-muted">Changes are saved with the product.</p>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={draft.apply}>Done</Button>
        </div>
      </div>
    </Dialog>
  );
}

function VariantPricingFields({
  draft,
  productPrice,
}: {
  draft: VariantDraft;
  productPrice: string;
}) {
  const { values, errors, notice, set } = draft;
  const fields = [
    {
      key: 'priceOverridePoisha',
      label: 'Regular price',
      error: errors?.price,
      placeholder: productPrice,
    },
    {
      key: 'salePricePoisha',
      label: 'Sale price',
      error: errors?.sale,
      placeholder: 'Optional',
    },
    {
      key: 'costPoisha',
      label: 'Cost',
      error: errors?.cost,
      placeholder: '—',
    },
  ] as const;
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {fields.map(({ key, label, error, placeholder }) => (
          <EditField key={key} label={label} error={error}>
            {(field) => (
              <VariantAmountInput
                {...field}
                inputMode="decimal"
                value={values[key]}
                placeholder={placeholder}
                onChange={(event) => set(key, event.target.value)}
              />
            )}
          </EditField>
        ))}
      </div>
      <VariantProfit
        price={values.salePricePoisha || values.priceOverridePoisha || productPrice}
        cost={values.costPoisha}
      />
      <BelowCostNotice notice={notice} />
    </div>
  );
}

function BelowCostNotice({ notice }: { notice: ReturnType<typeof variantPriceNotice> }) {
  if (notice?.tone !== 'warning') return null;
  return (
    <p role="status" className="text-xs text-warning">
      {notice.text}
    </p>
  );
}

const identifierFields = [
  { key: 'sku', label: 'SKU', maxLength: 200, placeholder: 'e.g. TS-BLK-M' },
  { key: 'barcode', label: 'Barcode', maxLength: 64, placeholder: 'ISBN, UPC, GTIN, etc.' },
] as const;

function VariantInventoryFields({
  draft,
  showStock,
}: {
  draft: VariantDraft;
  showStock?: boolean;
}) {
  const headingId = useId();
  return (
    <section className="space-y-3 border-t border-border pt-4" aria-labelledby={headingId}>
      <h3 id={headingId} className="text-sm font-semibold">
        Inventory
      </h3>
      {showStock && (
        <div className="sm:w-[calc(50%-0.375rem)]">
          <EditField label="Available stock" error={draft.errors?.stock}>
            {(field) => (
              <Input
                {...field}
                inputMode="numeric"
                value={draft.stockInput}
                onChange={(event) => draft.setStock(event.target.value)}
              />
            )}
          </EditField>
        </div>
      )}
      <div className="grid gap-3 sm:grid-cols-2">
        {identifierFields.map(({ key, label, maxLength, placeholder }) => (
          <EditField key={key} label={label}>
            {(field) => (
              <Input
                {...field}
                value={draft.values[key]}
                maxLength={maxLength}
                placeholder={placeholder}
                onChange={(event) => draft.set(key, event.target.value)}
              />
            )}
          </EditField>
        ))}
      </div>
    </section>
  );
}

function validatePrice(price: string, notice: ReturnType<typeof variantPriceNotice>) {
  if (!price) return '';
  const parsed = takaInput.safeParse(price);
  if (!parsed.success) return 'Enter taka with up to two decimal places.';
  if (parsed.data === 0) return 'Enter an amount above zero.';
  return notice?.tone === 'danger' ? notice.text : '';
}

function validateCost(cost: string) {
  return cost && !takaInput.safeParse(cost).success
    ? 'Enter taka with up to two decimal places.'
    : '';
}

function validateStock(input: string, reserved: number) {
  if (!/^\d*$/.test(input)) return 'Enter a whole number of units.';
  if (Number(input) + reserved > MAX_STOCK_QUANTITY) return 'That stock quantity is too large.';
  return '';
}

function VariantProfit({ price, cost }: { price: string; cost: string }) {
  const selling = takaInput.safeParse(price);
  const spent = takaInput.safeParse(cost);
  const profit = selling.success && spent.success ? selling.data - spent.data : null;
  const margin =
    profit !== null && selling.success && selling.data
      ? `${Math.round((profit / selling.data) * 100)}%`
      : '—';
  return (
    <dl className="flex flex-wrap gap-2 text-xs">
      {[
        { label: 'Profit', value: profit === null ? '—' : formatMoney(profit) },
        { label: 'Margin', value: margin },
      ].map(({ label, value }) => (
        <div
          key={label}
          className="flex gap-2 rounded-md border border-border bg-variation-surface px-2.5 py-1.5"
        >
          <dt className="text-text-muted">{label}</dt>
          <dd className="font-medium tabular-nums">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

type EditFieldProps = {
  label: string;
  error?: string;
  children: (field: {
    id: string;
    'aria-invalid'?: true;
    'aria-describedby'?: string;
  }) => ReactNode;
};

function EditField({ label, error, children }: EditFieldProps) {
  const id = useId();
  const errorId = error ? `${id}-error` : undefined;
  return (
    <div className="min-w-0 space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      {children({ id, 'aria-invalid': error ? true : undefined, 'aria-describedby': errorId })}
      {error && (
        <p id={errorId} role="alert" className="text-xs text-danger">
          {error}
        </p>
      )}
    </div>
  );
}
