import { Search } from 'lucide-react';
import { useId } from 'react';

import { Button } from '@dakly/ui/button';
import { Input } from '@dakly/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@dakly/ui/select';

import type { useRoleOptions } from '../api/roles';
import { parseMemberFilters, type MemberFilters as FilterValues } from '../member-filters';

// Radix Select rejects an empty value, so "no filter" gets a name of its own.
const allValues = 'all';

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
      <Select
        value={filters.role || allValues}
        onValueChange={(role) => onChange({ ...filters, role: role === allValues ? '' : role })}
      >
        <SelectTrigger aria-label="Filter by role" className="text-sm">
          <SelectValue />
        </SelectTrigger>
        <SelectContent
          position="popper"
          sideOffset={4}
          className="max-h-[var(--radix-select-content-available-height)] min-w-[var(--radix-select-trigger-width)] [overflow-y:auto]"
        >
          <SelectItem value={allValues}>All roles</SelectItem>
          {activeRole && filters.role ? (
            <SelectItem value={filters.role}>Selected role</SelectItem>
          ) : null}
          {roles.map(({ label, value }) => (
            <SelectItem key={value} value={value}>
              {label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <Select
        value={filters.status || allValues}
        onValueChange={(status) =>
          onChange({
            ...filters,
            ...parseMemberFilters({ ...filters, status: status === allValues ? '' : status }),
          })
        }
      >
        <SelectTrigger aria-label="Filter by status" className="text-sm">
          <SelectValue />
        </SelectTrigger>
        <SelectContent
          position="popper"
          sideOffset={4}
          className="max-h-[var(--radix-select-content-available-height)] min-w-[var(--radix-select-trigger-width)] [overflow-y:auto]"
        >
          <SelectItem value={allValues}>All statuses</SelectItem>
          <SelectItem value="active">Active</SelectItem>
          <SelectItem value="invited">Invited</SelectItem>
        </SelectContent>
      </Select>
    </>
  );
}
