'use client';
import { Columns3, Search } from 'lucide-react';
import { useEffect, useState } from 'react';

import { formatCount } from '@dakly/contracts/money';
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from '@dakly/ui/dropdown-menu';
import { Input } from '@dakly/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@dakly/ui/select';
import { TableFooter, TableToolbar } from '@dakly/ui/table';

import type { SocialAccount } from '../api/get-social-accounts';
import { sortPublished, type CalendarEntry, type PublishedSort } from '../post-calendar';
import {
  publishedColumnLabels,
  publishedColumns,
  publishedColumnsParam,
  type PublishedColumn,
} from '../published-columns';
import { AccountFilter } from './account-filter';
import { PublishedTable } from './published-table';
import { useSearchAsYouType } from '@/lib/use-search-as-you-type';

const pageSize = 12;

const sorts: { value: PublishedSort; label: string }[] = [
  { value: 'newest', label: 'Sort: Newest First' },
  { value: 'reach', label: 'Sort: Most Reach' },
  { value: 'reactions', label: 'Sort: Most Reactions' },
];

type PublishedListProps = {
  accounts: SocialAccount[];
  accountId: string | null;
  onAccount: (accountId: string | null) => void;
  entries: CalendarEntry[];
  sort: PublishedSort;
  onSort: (sort: PublishedSort) => void;
  search: string;
  onSearch: (search: string) => void;
  columns: PublishedColumn[];
  onColumns: (columns: string | null) => void;
  page: number;
  onPage: (page: number) => void;
  onOpen: (entry: CalendarEntry) => void;
};

export function PublishedList(props: PublishedListProps) {
  const {
    accounts,
    accountId,
    onAccount,
    entries,
    sort,
    onSort,
    search,
    onSearch,
    columns,
    onColumns,
    page,
    onPage,
    onOpen,
  } = props;
  const needle = search.trim().toLowerCase();
  const matching = entries.filter(
    ({ post }) => !needle || (post.caption ?? '').toLowerCase().includes(needle),
  );
  const pageCount = Math.max(1, Math.ceil(matching.length / pageSize));
  const current = Math.min(page, pageCount);
  const shown = sortPublished(matching, sort).slice((current - 1) * pageSize, current * pageSize);
  return (
    <section aria-label="Published posts">
      <TableToolbar className="gap-3 p-4">
        <PostSearch search={search} onSearch={onSearch} />
        <AccountFilter accounts={accounts} accountId={accountId} onChange={onAccount} />
        <SortSelect sort={sort} onSort={onSort} />
        <div className="ml-auto">
          <ColumnsMenu
            columns={columns}
            onChange={(chosen) => onColumns(publishedColumnsParam(chosen))}
          />
        </div>
      </TableToolbar>
      {shown.length ? (
        <PublishedTable entries={shown} accounts={accounts} columns={columns} onOpen={onOpen} />
      ) : (
        <p className="p-6 text-text-muted">
          {entries.length
            ? 'No published post matches your search.'
            : 'Nothing published yet. Posts appear here with their results once they go out.'}
        </p>
      )}
      <TableFooter
        summary={`Showing ${formatCount(shown.length)} of ${formatCount(matching.length)} · results update every 6 hours for 7 days, then daily for 30 days`}
        page={current}
        pageCount={pageCount}
        onPrevious={() => onPage(current - 1)}
        onNext={() => onPage(current + 1)}
      />
    </section>
  );
}

function PostSearch({ search, onSearch }: Pick<PublishedListProps, 'search' | 'onSearch'>) {
  const [typed, setTyped] = useState(search);
  useSearchAsYouType(typed, search, (next) => onSearch(next ?? ''));
  // Back and Forward change the address; the box follows it.
  useEffect(() => setTyped(search), [search]);
  return (
    <div role="search" className="relative min-w-0 flex-1 basis-56 lg:max-w-80">
      <Search
        aria-hidden="true"
        size={16}
        className="pointer-events-none absolute top-3 left-3 text-text-subtle"
      />
      <Input
        type="search"
        aria-label="Search posts by caption"
        value={typed}
        onChange={(event) => setTyped(event.target.value)}
        placeholder="Search posts by caption"
        className="pl-9 [&::-webkit-search-cancel-button]:hidden"
      />
    </div>
  );
}

function ColumnsMenu({
  columns,
  onChange,
}: {
  columns: PublishedColumn[];
  onChange: (columns: PublishedColumn[]) => void;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label="Columns"
        className="grid size-10 shrink-0 place-items-center rounded-md border border-input-border bg-surface text-text-secondary transition-colors hover:bg-surface-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
      >
        <Columns3 aria-hidden="true" size={18} strokeWidth={1.75} />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-52 p-2">
        {publishedColumns.map((column) => (
          <DropdownMenuCheckboxItem
            key={column}
            checked={columns.includes(column)}
            onCheckedChange={(on) =>
              onChange(
                publishedColumns.filter((each) => (each === column ? on : columns.includes(each))),
              )
            }
          >
            {publishedColumnLabels[column]}
          </DropdownMenuCheckboxItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function SortSelect({ sort, onSort }: Pick<PublishedListProps, 'sort' | 'onSort'>) {
  return (
    <Select
      value={sort}
      onValueChange={(value) => {
        const chosen = sorts.find((each) => each.value === value);
        if (chosen) onSort(chosen.value);
      }}
    >
      <SelectTrigger aria-label="Sort published posts" className="w-48">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {sorts.map(({ value, label }) => (
          <SelectItem key={value} value={value}>
            {label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
