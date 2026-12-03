import { Button } from '@dakly/ui/button';
import { Card } from '@dakly/ui/card';
import { Input } from '@dakly/ui/input';

import { reportCategories, reportSources, reportStatuses } from './report-labels';

type AbuseFiltersProps = {
  params: URLSearchParams;
  onChange: (params: URLSearchParams) => void;
};

export function AbuseFilters({ params, onChange }: AbuseFiltersProps) {
  return (
    <Card>
      <form
        aria-label="Filter abuse reports"
        className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4"
        onSubmit={(event) => {
          event.preventDefault();
          const filters = new URLSearchParams();
          for (const [key, value] of new FormData(event.currentTarget)) {
            const trimmed = String(value).trim();
            if (trimmed) filters.set(key, trimmed);
          }
          onChange(filters);
        }}
      >
        <label className="space-y-1">
          <span className="text-sm font-medium">Shop ID</span>
          <Input name="storeId" defaultValue={params.get('storeId') ?? ''} />
        </label>
        <FilterSelect
          name="status"
          label="Status"
          value={params.get('status') ?? 'open'}
          options={{ all: 'All statuses', ...reportStatuses }}
        />
        <FilterSelect
          name="source"
          label="Source"
          value={params.get('source') ?? ''}
          options={{ '': 'All sources', ...reportSources }}
        />
        <FilterSelect
          name="category"
          label="Category"
          value={params.get('category') ?? ''}
          options={{ '': 'All categories', ...reportCategories }}
        />
        <div className="flex flex-wrap gap-2 sm:col-span-2 lg:col-span-4">
          <Button type="submit">Apply filters</Button>
          <Button variant="secondary" type="reset" onClick={() => onChange(new URLSearchParams())}>
            Reset filters
          </Button>
        </div>
      </form>
    </Card>
  );
}

function FilterSelect({
  name,
  label,
  value,
  options,
}: {
  name: string;
  label: string;
  value: string;
  options: Record<string, string>;
}) {
  return (
    <label className="space-y-1">
      <span className="text-sm font-medium">{label}</span>
      <select
        name={name}
        defaultValue={value}
        className="h-10 w-full rounded-md border border-input-border bg-surface px-3 text-text focus-visible:outline-focus"
      >
        {Object.entries(options).map(([key, text]) => (
          <option key={key} value={key}>
            {text}
          </option>
        ))}
      </select>
    </label>
  );
}
