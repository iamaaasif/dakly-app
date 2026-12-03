'use client';

import { useId, useState, type KeyboardEvent } from 'react';

import type { AreaSearchResult } from '@dakly/contracts/delivery';
import { cn } from '@dakly/ui/cn';
import { Input } from '@dakly/ui/input';

import { useAreaSearch } from '@/lib/order-entry/search-areas';
import { useDebouncedValue } from '@/lib/use-debounced-value';

type AreaComboboxProps = {
  area: AreaSearchResult | null;
  onChange: (area: AreaSearchResult) => void;
  showDistrict?: boolean;
  className?: string;
  control: {
    id?: string;
    'aria-label'?: string;
    'aria-invalid'?: boolean;
    'aria-describedby'?: string;
  };
};

const arrowSteps: Record<string, number> = { ArrowDown: 1, ArrowUp: -1 };
const label = ({ name, districtName, kind }: AreaSearchResult) =>
  kind === 'district' ? name : `${name}, ${districtName}`;

function areaLabel(area: AreaSearchResult | null, showDistrict?: boolean) {
  return area && (showDistrict || area.kind !== 'district') ? label(area) : '';
}

function useAreaCombobox({
  area,
  onChange,
  showDistrict,
}: Pick<AreaComboboxProps, 'area' | 'onChange' | 'showDistrict'>) {
  const [term, setTerm] = useState<string | undefined>();
  const [active, setActive] = useState(0);
  const typed = useDebouncedValue((term ?? '').trim(), 250);
  const search = useAreaSearch(typed);
  const open = term !== undefined && term.trim().length >= 2;
  const results = open ? (search.data?.items ?? []) : [];

  function pick(result: AreaSearchResult | undefined) {
    if (!result) return;
    onChange(result);
    setTerm(undefined);
  }
  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    const arrow = arrowSteps[event.key] ?? 0;
    if (arrow) {
      event.preventDefault();
      setActive((now) => (results.length ? (now + arrow + results.length) % results.length : 0));
    } else if (event.key === 'Enter' && open && !event.ctrlKey && !event.metaKey) {
      event.preventDefault();
      pick(results[active]);
    } else if (event.key === 'Escape' && term !== undefined) {
      event.stopPropagation();
      setTerm(undefined);
    }
  }
  return {
    open,
    active,
    results,
    typed,
    searching: search.isFetching,
    shown: term ?? areaLabel(area, showDistrict),
    pick,
    onKeyDown,
    onChange: (value: string) => {
      setTerm(value);
      setActive(0);
    },
    close: () => setTerm(undefined),
    hover: setActive,
  };
}

export function AreaCombobox({
  area,
  onChange,
  showDistrict,
  className,
  control,
}: AreaComboboxProps) {
  const listId = useId();
  const box = useAreaCombobox({ area, onChange, showDistrict });
  const current = box.results[box.active];
  return (
    <div className="relative">
      <Input
        {...control}
        role="combobox"
        aria-expanded={box.open}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={box.open && current ? `${listId}-${current.id}` : undefined}
        autoComplete="off"
        placeholder="e.g. Mirpur 10"
        maxLength={60}
        value={box.shown}
        onChange={(event) => box.onChange(event.target.value)}
        onBlur={box.close}
        onKeyDown={box.onKeyDown}
        className={className}
      />
      {box.open && <AreaOptions id={listId} box={box} />}
    </div>
  );
}

function AreaOptions({ id, box }: { id: string; box: ReturnType<typeof useAreaCombobox> }) {
  return (
    <ul
      id={id}
      role="listbox"
      aria-label="Matching areas"
      onMouseDown={(event) => event.preventDefault()}
      className="motion-popover absolute inset-x-0 top-full z-20 mt-1 max-h-64 overflow-y-auto rounded-lg border border-border bg-surface p-1 shadow-overlay"
      data-state="open"
    >
      {box.results.length === 0 && (
        <li className="px-3 py-2 text-text-muted">
          {box.searching ? 'Searching…' : `No area matches “${box.typed}”`}
        </li>
      )}
      {box.results.map((result, index) => (
        <li
          key={result.id}
          id={`${id}-${result.id}`}
          role="option"
          aria-selected={index === box.active}
          onMouseMove={() => box.hover(index)}
          onClick={() => box.pick(result)}
          className={cn(
            'cursor-pointer rounded-md px-3 py-2',
            index === box.active && 'bg-surface-hover',
          )}
        >
          {label(result)}
        </li>
      ))}
    </ul>
  );
}
