'use client';
import { zodResolver } from '@hookform/resolvers/zod';
import { Download, Search, SlidersHorizontal, X } from 'lucide-react';
import { useEffect, useId, useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';

import { type ContactListQuery, contactListQuerySchema } from '@dakly/contracts/contacts';
import { formatCount } from '@dakly/contracts/money';
import { ApiError } from '@dakly/ui/api-client';
import { Button } from '@dakly/ui/button';
import { cn } from '@dakly/ui/cn';
import { Input } from '@dakly/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@dakly/ui/select';
import { SheetDialog } from '@dakly/ui/sheet';
import { TableToolbar } from '@dakly/ui/table';
import { useToast } from '@dakly/ui/toast';

import { useExportCustomers } from '../api/export-customers';
import type { CustomerColumn } from '../customer-columns';
import {
  purchaseWindowOptions,
  sortOptions,
  sourceOptions,
  spendRangeOf,
  spendRanges,
} from '../customer-filter-options';
import {
  type CustomerFilterChange,
  type ListHref,
  customersHref,
  defaultCustomerSort,
} from '../customers-query';
import { CustomerColumnsMenu } from './customer-columns-menu';
import { useSessionContext } from '@/lib/session-context';
import { useSearchAsYouType } from '@/lib/use-search-as-you-type';
import { useUrlRouter } from '@/lib/use-url-query';

const searchSchema = contactListQuerySchema.pick({ search: true });
type SearchInput = { search?: string };

type CustomerToolbarProps = {
  query: ContactListQuery;
  columns: CustomerColumn[];
  searchError?: string;
};

export function CustomerToolbar({ query, columns, searchError }: CustomerToolbarProps) {
  const router = useUrlRouter();
  const hrefFor: ListHref = (chosen, next) => customersHref(query, chosen, next);
  const change = (next: CustomerFilterChange) => router.push(hrefFor(columns, next));
  return (
    <TableToolbar className="gap-3 p-4">
      <SearchField query={query} columns={columns} hrefFor={hrefFor} searchError={searchError} />
      <div className="hidden flex-wrap gap-2 md:flex">
        <CustomerFilterControls query={query} change={change} />
      </div>
      <CustomerFiltersSheet query={query} change={change} />
      <div className="ml-auto flex items-center gap-2">
        <ExportButton query={query} noun="customer" />
        <CustomerColumnsMenu query={query} columns={columns} hrefFor={hrefFor} />
      </div>
    </TableToolbar>
  );
}

type CustomerFiltersProps = {
  query: ContactListQuery;
  change: (next: CustomerFilterChange) => void;
};

function CustomerFiltersSheet({ query, change }: CustomerFiltersProps) {
  const [open, setOpen] = useState(false);
  const active = [
    Boolean(query.source),
    query.minSpendPoisha !== undefined || query.maxSpendPoisha !== undefined,
    Boolean(query.lastPurchase),
    query.sort !== defaultCustomerSort,
  ].filter(Boolean).length;
  const clear = () =>
    change({
      source: undefined,
      minSpendPoisha: undefined,
      maxSpendPoisha: undefined,
      lastPurchase: undefined,
      sort: defaultCustomerSort,
    });
  return (
    <SheetDialog
      title="Filter customers"
      open={open}
      onOpenChange={setOpen}
      pending={false}
      className="rounded-t-xl top-auto max-h-[85dvh] rounded-b-none"
      trigger={
        <Button
          variant="secondary"
          className="gap-2 md:hidden"
          aria-label={active ? `Filters, ${active} active` : 'Filters'}
        >
          <SlidersHorizontal aria-hidden="true" size={16} />
          Filters
          {active ? <span className="tabular-nums">{active}</span> : null}
        </Button>
      }
    >
      <div className="grid gap-4">
        <CustomerFilterControls query={query} change={change} showLabels />
        <Button variant="secondary" disabled={active === 0} onClick={clear}>
          Clear filters
        </Button>
      </div>
    </SheetDialog>
  );
}

function CustomerFilterControls({
  query,
  change,
  showLabels = false,
}: CustomerFiltersProps & { showLabels?: boolean }) {
  const Filter = showLabels ? NativeFilterSelect : FilterSelect;
  const anyValue = 'any';
  const pick = (value: string) => (value === anyValue ? undefined : value);
  const spend = spendRangeOf(query);

  return (
    <>
      <Filter
        label="Source"
        value={query.source ?? anyValue}
        onChange={(value) => change({ source: pick(value) as ContactListQuery['source'] })}
        options={[{ value: anyValue, label: 'Any source' }, ...sourceOptions]}
      />
      <Filter
        label="Spending"
        value={spend?.id ?? anyValue}
        onChange={(value) => {
          const range = spendRanges.find((each) => each.id === value);
          change({
            minSpendPoisha: range && 'min' in range ? range.min : undefined,
            maxSpendPoisha: range && 'max' in range ? range.max : undefined,
          });
        }}
        options={[
          { value: anyValue, label: 'Any spending' },
          ...spendRanges.map(({ id, label }) => ({ value: id, label })),
        ]}
      />
      <Filter
        label="Time"
        value={query.lastPurchase ?? anyValue}
        onChange={(value) =>
          change({ lastPurchase: pick(value) as ContactListQuery['lastPurchase'] })
        }
        options={[{ value: anyValue, label: 'Any time' }, ...purchaseWindowOptions]}
      />
      <Filter
        label="Sort"
        prefix="Sort:"
        value={query.sort}
        onChange={(value) => change({ sort: value as ContactListQuery['sort'] })}
        options={sortOptions}
      />
    </>
  );
}

type FilterSelectProps = {
  label: string;
  className?: string;
  prefix?: string;
  value: string;
  onChange: (value: string) => void;
  options: { value: string; label: string }[];
};

export function FilterSelect({
  label,
  className,
  prefix,
  value,
  onChange,
  options,
}: FilterSelectProps) {
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger aria-label={label} className={cn('text-sm sm:w-auto sm:min-w-0', className)}>
        <span className="flex min-w-0 gap-1">
          {prefix ? <span className="text-text-muted">{prefix}</span> : null}
          <SelectValue />
        </span>
      </SelectTrigger>
      <SelectContent position="popper" align="start">
        {options.map((option) => (
          <SelectItem key={option.value} value={option.value}>
            {option.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

function NativeFilterSelect({
  label,
  value,
  onChange,
  options,
}: Pick<FilterSelectProps, 'label' | 'value' | 'onChange' | 'options'>) {
  const id = useId();
  return (
    <div className="space-y-1">
      <label htmlFor={id} className="block text-sm font-medium">
        {label}
      </label>
      <select
        id={id}
        value={value}
        onChange={(event) => onChange(event.currentTarget.value)}
        className="min-h-10 w-full min-w-0 rounded-md border border-input-border bg-surface px-3 py-2 text-base text-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
      >
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </div>
  );
}

type SearchFieldProps = CustomerToolbarProps & { hrefFor: ListHref };

export function SearchField({ query, columns, hrefFor, searchError }: SearchFieldProps) {
  const router = useUrlRouter();
  const form = useForm<SearchInput>({
    resolver: zodResolver(searchSchema),
    defaultValues: { search: query.search },
    errors: searchError ? { search: { type: 'server', message: searchError } } : undefined,
  });
  const apply = (search: string | undefined) => router.replace(hrefFor(columns, { search }));
  const submit = form.handleSubmit((values) =>
    router.push(hrefFor(columns, { search: values.search })),
  );
  const typed = useWatch({ control: form.control, name: 'search' });
  useSearchAsYouType(typed, query.search, apply);
  // Back and Forward change the address; the box follows it.
  useEffect(() => {
    if ((form.getValues('search')?.trim() || undefined) !== query.search)
      form.reset({ search: query.search });
  }, [form, query.search]);
  const field = form.register('search', {
    setValueAs: (value: string) => value.trim() || undefined,
  });
  const error = form.formState.errors.search?.message;
  return (
    <form onSubmit={submit} className="relative w-full min-w-0 sm:w-80" role="search">
      <Search
        aria-hidden="true"
        size={16}
        className="pointer-events-none absolute top-3 left-3 text-text-subtle"
      />
      <Input
        {...field}
        type="search"
        aria-label="Search"
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? 'customer-search-error' : undefined}
        placeholder="Search name, phone, email or area..."
        className="pl-9 [&::-webkit-search-cancel-button]:hidden"
      />
      {typed ? (
        <button
          type="button"
          aria-label="Clear search"
          onClick={() => form.setValue('search', undefined, { shouldDirty: true })}
          className="absolute top-0 right-0 flex size-10 items-center justify-center text-text-muted hover:text-text focus-visible:outline-2 focus-visible:outline-focus"
        >
          <X aria-hidden="true" size={16} strokeWidth={1.75} />
        </button>
      ) : null}
      {error ? (
        <p id="customer-search-error" role="alert" className="pt-1 text-sm text-danger">
          {error}
        </p>
      ) : null}
    </form>
  );
}

export function ExportButton({
  query,
  noun,
}: {
  query: ContactListQuery;
  noun: 'customer' | 'contact';
}) {
  const { data: context } = useSessionContext();
  const exportCustomers = useExportCustomers();
  const showToast = useToast();
  if (!context?.currentStore?.canExportCustomers) return null;
  const { type, source, tag, minSpendPoisha, maxSpendPoisha, lastPurchase, search, hasOrdered } =
    query;
  const filters = {
    type,
    source,
    tag,
    minSpendPoisha,
    maxSpendPoisha,
    lastPurchase,
    search,
    hasOrdered,
  };
  return (
    <Button
      variant="secondary"
      className="gap-2"
      loading={exportCustomers.isPending}
      onClick={() =>
        exportCustomers.mutate(filters, {
          onSuccess: (count) =>
            showToast(
              `Exporting ${formatCount(count)} ${count === 1 ? noun : `${noun}s`} to Excel. Check your downloads in a moment.`,
            ),
          onError: (error) =>
            showToast(
              error instanceof ApiError
                ? error.message
                : 'The file could not be downloaded. Try again.',
            ),
        })
      }
    >
      <Download aria-hidden="true" size={16} strokeWidth={1.75} /> Export
    </Button>
  );
}
