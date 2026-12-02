'use client';

import { GripVertical, Pencil, Trash2 } from 'lucide-react';
import { useRef, useState, type DragEvent, type RefCallback } from 'react';
import { useFormContext, useWatch } from 'react-hook-form';

import {
  createProductSchema,
  takaInput,
  type ProductFormValues,
  type ProductResponse,
} from '@dakly/contracts/products';
import { Button } from '@dakly/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@dakly/ui/dropdown-menu';

import {
  MAX_OPTIONS,
  MAX_VARIANTS,
  applyOptions,
  blankVariant,
  moveOption,
  optionNameKey,
  removeOptionAt,
  seedVariantPrices,
  sharedStockThreshold,
  sizeSuggestions,
  valueSuggestions,
  withSuggestions,
  type GridOption,
  variantSalePriceError,
} from '../product-variant-grid';
import { OptionChips, OptionDraft } from './product-option-draft';
import { ProductSuggestOptions } from './product-suggest-options';

const dirty = { shouldDirty: true } as const;
const optionStarts = ['Color', 'Size', 'Material', 'Other option'] as const;

export function useGridOptions() {
  const form = useFormContext<ProductFormValues>();
  const [currentOptions, currentVariants] = useWatch({
    control: form.control,
    name: ['options', 'variants'],
  });
  const options: GridOption[] = currentOptions ?? [];
  const variants = currentVariants ?? [];
  const write = (next: ReturnType<typeof moveOption>) => {
    form.setValue('options', next.options, dirty);
    form.setValue('variants', next.variants, dirty);
  };
  return {
    options,
    variants,
    setOptions: (next: GridOption[]) => {
      const rows = applyOptions(options, next, variants);
      if (options.length || !next.length) return write({ options: next, variants: rows });
      const [regular, sale, negotiating] = form.getValues([
        'pricePoisha',
        'compareAtPricePoisha',
        'negotiationEnabled',
      ]);
      if (negotiating) form.setValue('negotiationEnabled', false, dirty);
      if (regular && !takaInput.safeParse(regular).success) form.setValue('pricePoisha', '', dirty);
      if (sale && variantSalePriceError(regular, sale))
        form.setValue('compareAtPricePoisha', '', dirty);
      write({
        options: next,
        variants: seedVariantPrices(rows, { regular, sale }),
      });
    },
    removeOption: (index: number) => write(removeOptionAt(options, variants, index)),
    clearOptions: () =>
      write({
        options: [],
        variants: [
          { ...blankVariant([], []), lowStockThreshold: sharedStockThreshold(variants) ?? '' },
        ],
      }),
    reorderOption: (from: number, to: number) => write(moveOption(options, variants, { from, to })),
  };
}

type EditingOption = { index: number; option: GridOption };

type ProductOptionEditorProps = {
  product?: ProductResponse;
  onDraftChange: (editing: boolean) => void;
  onRemoveAll: (afterConfirm?: () => void) => void;
};

export function ProductOptionEditor({
  product,
  onDraftChange,
  onRemoveAll,
}: ProductOptionEditorProps) {
  const grid = useGridOptions();
  const { options, setOptions, removeOption } = grid;
  const [editing, setEditing] = useState<EditingOption | null>(null);
  const { focusTarget, restoreFocus } = useOptionFocus();
  const close = (action: string) => {
    focusTarget.current = action;
    setEditing(null);
    onDraftChange(false);
  };
  const deleteOption = (index: number) => {
    const closeDraft = editing ? () => close('') : undefined;
    if (options.length === 1) {
      onRemoveAll(closeDraft);
      return;
    }
    removeOption(index);
    closeDraft?.();
  };
  if (editing)
    return (
      <OptionDraft
        option={editing.option}
        onApply={(draft) => {
          const result = applyOptionDraft(options, editing.index, draft);
          if (typeof result === 'string') return result;
          setOptions(result);
          close(`edit:${result[editing.index]!.name}`);
          return null;
        }}
        onCancel={() => close(editingAction(editing, options.length))}
        onDelete={editing.index < options.length ? () => deleteOption(editing.index) : undefined}
      />
    );
  return (
    <OptionSettings
      grid={grid}
      product={product}
      onRemove={deleteOption}
      onEdit={(draft) => {
        setEditing(draft);
        onDraftChange(true);
      }}
      restoreFocus={restoreFocus}
    />
  );
}

function useOptionFocus() {
  const focusTarget = useRef<string | null>(null);
  const restoreFocus = (element: HTMLDivElement | null) => {
    if (!element || focusTarget.current === null) return;
    const actions = [...element.querySelectorAll<HTMLButtonElement>('button[data-option-action]')];
    const target = actions.find(({ dataset }) => dataset.optionAction === focusTarget.current);
    (target ?? actions[0])?.focus();
    focusTarget.current = null;
  };
  return { focusTarget, restoreFocus };
}

type OptionSettingsProps = {
  grid: ReturnType<typeof useGridOptions>;
  product?: ProductResponse;
  onEdit: (editing: EditingOption) => void;
  onRemove: (index: number) => void;
  restoreFocus: RefCallback<HTMLDivElement>;
};

function OptionSettings({ grid, product, onEdit, onRemove, restoreFocus }: OptionSettingsProps) {
  const { options, reorderOption, setOptions } = grid;
  return (
    <div className="space-y-3" ref={restoreFocus}>
      <SavedOptions
        options={options}
        onEdit={(index) => onEdit({ index, option: options[index]! })}
        onRemove={onRemove}
        onMove={reorderOption}
      />
      <div className="flex flex-wrap items-center gap-2">
        {options.length < MAX_OPTIONS ? (
          <StartOptions
            options={options}
            onStart={(name) =>
              onEdit({ index: options.length, option: presetOption(name, options) })
            }
          />
        ) : null}
        <ProductSuggestOptions
          product={product}
          onAdd={(suggested) => {
            const next = withSuggestions(options, suggested);
            const problem = variantLimitError(next);
            if (!problem) setOptions(next);
            return problem;
          }}
        />
      </div>
    </div>
  );
}

function applyOptionDraft(options: GridOption[], index: number, draft: GridOption) {
  const parsed = createProductSchema.shape.options.unwrap().element.safeParse(draft);
  if (!parsed.success) return parsed.error.issues[0]!.message;
  const next = [...options];
  next[index] = parsed.data;
  const name = optionNameKey(parsed.data.name);
  if (options.some((option, position) => position !== index && optionNameKey(option.name) === name))
    return 'Choose a different option name.';
  return variantLimitError(next) ?? next;
}

function variantCount(options: GridOption[]) {
  return options.reduce((total, option) => total * option.values.length, 1);
}

function presetOption(name: string, options: GridOption[]): GridOption {
  const commonValues = name === 'Size' ? sizeSuggestions : valueSuggestions(name).slice(0, 4);
  const remaining = Math.floor(MAX_VARIANTS / variantCount(options));
  return { name, values: commonValues.slice(0, remaining) };
}

function variantLimitError(options: GridOption[]) {
  if (variantCount(options) <= MAX_VARIANTS) return null;
  return `A product can have up to ${MAX_VARIANTS} variants. Remove a value first.`;
}

function editingAction(editing: EditingOption, optionCount: number) {
  if (editing.index < optionCount) return `edit:${editing.option.name}`;
  return `start:${editing.option.name || 'Other option'}`;
}

function StartOptions({
  options,
  onStart,
}: {
  options: GridOption[];
  onStart: (name: string) => void;
}) {
  const names = new Set(options.map(({ name }) => optionNameKey(name)));
  return optionStarts
    .filter((name) => name === 'Other option' || !names.has(optionNameKey(name)))
    .map((name) => (
      <Button
        key={name}
        data-option-action={`start:${name}`}
        variant="secondary"
        className="border-transparent bg-variation-control px-3 hover:bg-variation-border"
        onClick={() => onStart(name === 'Other option' ? '' : name)}
      >
        + {name}
      </Button>
    ));
}

type SavedOptionsProps = {
  options: GridOption[];
  onEdit: (index: number) => void;
  onRemove: (index: number) => void;
  onMove: (from: number, to: number) => void;
};

function SavedOptions({ options, onEdit, onRemove, onMove }: SavedOptionsProps) {
  const [dragging, setDragging] = useState<number | null>(null);
  if (!options.length) return null;
  return (
    <ul aria-label="Product options" className="space-y-3">
      {options.map((option, index) => (
        <li
          key={option.name}
          className="flex items-center gap-2 rounded-md border border-variation-border bg-surface p-3 sm:gap-3 sm:px-4"
          onDragOver={(event) => {
            if (dragging !== null) event.preventDefault();
          }}
          onDrop={(event) => {
            if (dragging === null) return;
            event.preventDefault();
            if (dragging !== index) onMove(dragging, index);
            setDragging(null);
          }}
        >
          <OptionMoveControls
            name={option.name}
            index={index}
            count={options.length}
            onMove={(to) => onMove(index, to)}
            onStart={(event) => {
              event.dataTransfer.effectAllowed = 'move';
              event.dataTransfer.setData('text/plain', option.name);
              setDragging(index);
            }}
            onStop={() => setDragging(null)}
          />
          <div className="min-w-0 flex-1 space-y-2.5">
            <p className="text-base wrap-anywhere">{option.name}</p>
            <div className="flex flex-wrap gap-1.5">
              <OptionChips option={option} />
            </div>
          </div>
          <OptionRowActions
            option={option.name}
            onEdit={() => onEdit(index)}
            onRemove={() => onRemove(index)}
          />
        </li>
      ))}
    </ul>
  );
}

type OptionMoveControlsProps = {
  name: string;
  index: number;
  count: number;
  onMove: (to: number) => void;
  onStart: (event: DragEvent<HTMLButtonElement>) => void;
  onStop: () => void;
};

function OptionMoveControls({
  name,
  index,
  count,
  onMove,
  onStart,
  onStop,
}: OptionMoveControlsProps) {
  const icon = <GripVertical size={16} aria-hidden="true" />;
  return (
    <>
      <Button
        variant="secondary"
        className="hidden min-w-6 cursor-grab border-transparent px-0 text-text-muted md:inline-flex pointer-coarse:hidden"
        aria-label={`Move ${name}`}
        aria-keyshortcuts="ArrowUp ArrowDown"
        disabled={count < 2}
        draggable={count > 1}
        onDragStart={onStart}
        onDragEnd={onStop}
        onKeyDown={(event) => {
          const next = keyboardPosition(event.key, index, count);
          if (next === index) return;
          event.preventDefault();
          const handle = event.currentTarget;
          onMove(next);
          requestAnimationFrame(() => handle.focus());
        }}
      >
        {icon}
      </Button>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="secondary"
            className="px-0 md:hidden pointer-coarse:inline-flex"
            aria-label={`Reorder ${name}`}
            disabled={count < 2}
          >
            {icon}
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuItem disabled={index === 0} onSelect={() => onMove(index - 1)}>
            Move up
          </DropdownMenuItem>
          <DropdownMenuItem disabled={index === count - 1} onSelect={() => onMove(index + 1)}>
            Move down
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </>
  );
}

function keyboardPosition(key: string, index: number, length: number) {
  if (key === 'ArrowUp') return Math.max(0, index - 1);
  if (key === 'ArrowDown') return Math.min(length - 1, index + 1);
  return index;
}

type OptionRowActionsProps = {
  option: string;
  onEdit: () => void;
  onRemove: () => void;
};

function OptionRowActions({ option, onEdit, onRemove }: OptionRowActionsProps) {
  return (
    <>
      <Button
        variant="secondary"
        data-option-action={`edit:${option}`}
        aria-label={`Edit ${option}`}
        onClick={onEdit}
        className="border-transparent bg-variation-control px-0 hover:bg-variation-border"
      >
        <Pencil size={16} aria-hidden="true" />
      </Button>
      <Button
        variant="secondary"
        aria-label={`Delete ${option}`}
        onClick={onRemove}
        className="border-transparent bg-variation-control px-0 hover:bg-variation-border"
      >
        <Trash2 size={16} aria-hidden="true" />
      </Button>
    </>
  );
}
