'use client';
import { useState, type ComponentProps } from 'react';

import { Button } from '@dakly/ui/button';
import { cn } from '@dakly/ui/cn';
import { Input } from '@dakly/ui/input';

import type { VariantBulkField } from '../product-variant-grid';

const bulkFields: { field: VariantBulkField; label: string }[] = [
  { field: 'priceOverridePoisha', label: 'Set regular price' },
  { field: 'salePricePoisha', label: 'Set sale price' },
  { field: 'costPoisha', label: 'Set cost' },
  { field: 'initialStock', label: 'Set stock' },
];

type ProductVariantBulkBarProps = {
  selectedCount: number;
  totalCount: number;
  showStock: boolean;
  missingCount: number;
  onSet: (field: VariantBulkField, value: string) => string | void;
  onRemove: () => void;
  onAddMissing: () => void;
};

export function ProductVariantBulkBar(props: ProductVariantBulkBarProps) {
  const { selectedCount, totalCount, showStock, missingCount } = props;
  // With nothing selected the same actions run on every variant.
  const targetCount = selectedCount || totalCount;
  const [editing, setEditing] = useState<BulkField | null>(null);
  return (
    <div
      className={cn(
        'flex flex-wrap items-center gap-2 text-sm text-text-muted',
        selectedCount > 0 &&
          'order-first rounded-md border border-variation-border bg-variation-surface p-2 text-text',
      )}
    >
      <span className="font-medium">
        {selectedCount ? `${selectedCount} selected` : 'Apply to all variants'}
      </span>
      {totalCount && editing ? (
        <BulkEditor
          editing={editing}
          count={targetCount}
          onApply={(value) => props.onSet(editing.field, value)}
          onClose={() => setEditing(null)}
        />
      ) : null}
      {totalCount && !editing ? (
        <>
          {bulkFields
            .filter(({ field }) => showStock || field !== 'initialStock')
            .map((bulk) => (
              <SmallButton key={bulk.field} onClick={() => setEditing(bulk)}>
                {bulk.label}
              </SmallButton>
            ))}
          {selectedCount ? <SmallButton onClick={props.onRemove}>Remove</SmallButton> : null}
        </>
      ) : null}
      {missingCount ? (
        <SmallButton onClick={props.onAddMissing}>
          Add missing combinations ({missingCount})
        </SmallButton>
      ) : null}
    </div>
  );
}

type BulkField = { field: VariantBulkField; label: string };

type BulkEditorProps = {
  editing: BulkField;
  count: number;
  onApply: (value: string) => string | void;
  onClose: () => void;
};

function BulkEditor({ editing, count, onApply, onClose }: BulkEditorProps) {
  const [value, setValue] = useState('');
  const [error, setError] = useState('');
  const apply = () => {
    const message = onApply(value.trim());
    if (message) setError(message);
    else onClose();
  };
  return (
    <>
      <Input
        aria-label={editing.label}
        inputMode="decimal"
        autoFocus
        placeholder={editing.field === 'salePricePoisha' ? 'Blank clears sale' : undefined}
        value={value}
        aria-invalid={Boolean(error)}
        className="h-8 min-h-8 w-28 py-1"
        onChange={(event) => setValue(event.target.value)}
        onKeyDown={(event) => {
          if (event.key !== 'Enter') return;
          event.preventDefault();
          apply();
        }}
      />
      <Button type="button" className="h-8 px-2.5 text-xs" onClick={apply}>
        Apply to {count}
      </Button>
      <SmallButton onClick={onClose}>Cancel</SmallButton>
      {error && (
        <p role="alert" className="basis-full text-xs text-danger">
          {error}
        </p>
      )}
    </>
  );
}

function SmallButton({ children, ...props }: ComponentProps<typeof Button>) {
  return (
    <Button type="button" variant="secondary" className="h-8 px-2.5 text-xs" {...props}>
      {children}
    </Button>
  );
}
