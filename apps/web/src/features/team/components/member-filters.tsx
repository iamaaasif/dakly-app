import { Search } from 'lucide-react';
import { useId } from 'react';

import { Button } from '@dakly/ui/button';
import { Input } from '@dakly/ui/input';

import type { useRoleOptions } from '../api/roles';
import { parseMemberFilters, type MemberFilters as FilterValues } from '../member-filters';

export function MemberFilters({
  filters,
  roles,
  partial,
  roleOptions,
  onChange,
}: {
  filters: FilterValues;
  roles: { label: string; value: string }[];
  partial: boolean;
  roleOptions?: ReturnType<typeof useRoleOptions>;
  onChange: (next: FilterValues) => void;
}) {
  const pageHint = useId();
  return (
    <div
      role="search"
      aria-label="Team filters"
      className="space-y-2 border-b border-border px-4 py-3"
    >
      <div className="grid gap-2 sm:flex sm:flex-wrap">
        <label className="relative min-w-0 sm:w-64">
          <span className="sr-only">Search members</span>
          <Search
            size={16}
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 left-3 my-auto text-text-muted"
          />
          <Input
            type="search"
            value={filters.search ?? ''}
            placeholder="Search name, email or phone"
            aria-describedby={partial ? pageHint : undefined}
            maxLength={100}
            className="pl-9"
            onChange={(event) => onChange({ ...filters, search: event.target.value })}
          />
        </label>
        <MemberFilterSelects {...{ filters, roles, onChange }} />
        {roleOptions?.hasNextPage && (
          <Button
            variant="secondary"
            loading={roleOptions.isFetchingNextPage}
            onClick={() => void roleOptions.fetchNextPage()}
          >
            Load more roles
          </Button>
        )}
      </div>
      {partial ? (
        <p id={pageHint} className="text-xs text-text-muted">
          Search applies to members on this page.
        </p>
      ) : null}
    </div>
  );
}

function MemberFilterSelects({
  filters,
  roles,
  onChange,
}: {
  filters: FilterValues;
  roles: { label: string; value: string }[];
  onChange: (next: FilterValues) => void;
}) {
  const activeRole = filters.role && !roles.some((role) => role.value === filters.role);
  return (
    <>
      <label className="flex">
        <span className="sr-only">Filter by role</span>
        <select
          value={filters.role ?? ''}
          onChange={(event) => onChange({ ...filters, role: event.target.value })}
          className="min-h-10 w-full rounded-md border border-input-border bg-surface px-3 text-sm"
        >
          <option value="">All roles</option>
          {activeRole ? <option value={filters.role}>Selected role</option> : null}
          {roles.map(({ label, value }) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </label>
      <label className="flex">
        <span className="sr-only">Filter by status</span>
        <select
          value={filters.status ?? ''}
          onChange={(event) =>
            onChange({
              ...filters,
              ...parseMemberFilters({ ...filters, status: event.target.value }),
            })
          }
          className="min-h-10 w-full rounded-md border border-input-border bg-surface px-3 text-sm"
        >
          <option value="">All statuses</option>
          <option value="active">Active</option>
          <option value="invited">Invited</option>
        </select>
      </label>
    </>
  );
}
