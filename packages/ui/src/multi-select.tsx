'use client';

import { Plus } from 'lucide-react';
import { useId, useState, type ReactNode } from 'react';

import { Button } from './button';
import { Checkbox } from './checkbox';
import { Input } from './input';
import { Label } from './label';
import { Popover, PopoverAnchor, PopoverContent, PopoverTrigger } from './popover';

type MultiSelectItem = { value: string; decoration?: ReactNode };

type MultiSelectProps = {
  label: string;
  triggerLabel: string;
  children: ReactNode;
  items: MultiSelectItem[];
  selected: string[];
  onChange: (values: string[]) => void;
  onAddValue: (value: string) => void;
};

export function MultiSelect({
  label,
  triggerLabel,
  children,
  items,
  selected,
  onChange,
  onAddValue,
}: MultiSelectProps) {
  const id = useId();
  const checked = new Set(selected);
  const allSelected = items.length > 0 && items.every(({ value }) => checked.has(value));
  return (
    <Popover>
      <ValueField triggerLabel={triggerLabel}>{children}</ValueField>
      <PopoverContent
        aria-label={label}
        className="flex max-h-[var(--radix-popover-content-available-height)] w-[var(--radix-popover-trigger-width)] flex-col p-1"
      >
        {items.length > 0 ? (
          <>
            <div className="shrink-0 border-b border-border pb-1">
              <Choice
                id={`${id}-all`}
                label="Select all"
                checked={allSelected || (selected.length > 0 ? 'indeterminate' : false)}
                onChange={(enabled) => onChange(enabled ? items.map(({ value }) => value) : [])}
              />
            </div>
            <div className="max-h-56 min-h-0 overflow-y-auto py-1">
              {items.map(({ value, decoration }, index) => (
                <Choice
                  key={value}
                  id={`${id}-${index}`}
                  label={value}
                  decoration={decoration}
                  checked={checked.has(value)}
                  onChange={(enabled) =>
                    onChange(
                      enabled ? [...selected, value] : selected.filter((item) => item !== value),
                    )
                  }
                />
              ))}
            </div>
          </>
        ) : null}
        <div className="shrink-0 border-t border-border pt-1">
          <NewValue onAdd={onAddValue} />
        </div>
      </PopoverContent>
    </Popover>
  );
}

function ValueField({
  children,
  triggerLabel,
}: Pick<MultiSelectProps, 'children' | 'triggerLabel'>) {
  return (
    <PopoverAnchor asChild>
      <div className="flex min-h-11 flex-wrap items-center gap-1.5 rounded-md border border-input-border bg-surface px-1.5">
        {children}
        <PopoverTrigger asChild>
          <Button
            variant="link"
            aria-label={triggerLabel}
            className="min-w-max flex-1 justify-start px-2 text-sm font-normal text-text-muted hover:text-text"
          >
            Add item
          </Button>
        </PopoverTrigger>
      </div>
    </PopoverAnchor>
  );
}

type ChoiceProps = {
  id: string;
  label: string;
  checked: boolean | 'indeterminate';
  decoration?: ReactNode;
  onChange: (enabled: boolean) => void;
};

function Choice({ id, label, checked, decoration, onChange }: ChoiceProps) {
  return (
    <div className="flex min-h-10 items-center gap-3 rounded-md px-2 hover:bg-surface-muted">
      <Checkbox id={id} checked={checked} onCheckedChange={(next) => onChange(next === true)} />
      <Label
        htmlFor={id}
        className="flex min-h-10 min-w-0 flex-1 cursor-pointer items-center gap-2"
      >
        {decoration}
        <span className="wrap-anywhere">{label}</span>
      </Label>
    </div>
  );
}

function NewValue({ onAdd }: { onAdd: (value: string) => void }) {
  const [entering, setEntering] = useState(false);
  const [value, setValue] = useState('');
  const id = useId();
  const add = () => {
    if (!value.trim()) return;
    onAdd(value.trim());
    setValue('');
  };
  if (!entering)
    return (
      <Button
        variant="secondary"
        className="w-full justify-start border-transparent bg-surface-muted px-2"
        onClick={() => setEntering(true)}
      >
        <Plus size={16} aria-hidden="true" />
        Add new value
      </Button>
    );
  return (
    <div className="space-y-1.5 p-1">
      <Label htmlFor={id}>Add new value</Label>
      <div className="flex gap-2">
        <Input
          id={id}
          autoFocus
          value={value}
          onChange={(event) => setValue(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;
            event.preventDefault();
            add();
          }}
        />
        <Button type="button" variant="secondary" disabled={!value.trim()} onClick={add}>
          Add
        </Button>
      </div>
    </div>
  );
}
