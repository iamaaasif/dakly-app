'use client';
import { Pencil } from 'lucide-react';
import { useState } from 'react';

import { formatCount } from '@dakly/contracts/money';
import { Checkbox } from '@dakly/ui/checkbox';
import { DropdownMenuItem } from '@dakly/ui/dropdown-menu';
import { RowActionsMenu } from '@dakly/ui/row-actions-menu';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@dakly/ui/table';

import type { SocialAccount } from '../api/get-social-accounts';
import { publishedTotals, type CalendarEntry } from '../post-calendar';
import { networkNames } from '../social-labels';
import { PlatformPills } from './platform-pills';
import { postTitle } from './post-chip';
import { formatDateAtTime } from '@/lib/format-date';

export const publishedColumns = [
  'platform',
  'date',
  'reach',
  'reactions',
  'comments',
  'shares',
  'linkClicks',
] as const;
export type PublishedColumn = (typeof publishedColumns)[number];

export const publishedColumnLabels: Record<PublishedColumn, string> = {
  platform: 'Platform',
  date: 'Date',
  reach: 'Reach',
  reactions: 'Reactions',
  comments: 'Comments',
  shares: 'Shares',
  linkClicks: 'Link clicks',
};

type PublishedTableProps = {
  entries: CalendarEntry[];
  accounts: SocialAccount[];
  columns: PublishedColumn[];
  onOpen: (entry: CalendarEntry) => void;
};

const headClass =
  'px-2 text-xs font-semibold tracking-wide whitespace-nowrap text-text-muted uppercase';

// Meta does not send share counts yet, so that column stays empty until it does.
function metric(entry: CalendarEntry, column: PublishedColumn): number | null {
  const totals = publishedTotals(entry.post);
  if (column === 'reach' || column === 'reactions' || column === 'comments') return totals[column];
  return column === 'linkClicks' ? totals.linkTaps : null;
}

function Count({ value }: { value: number | null }) {
  return value === null ? (
    <>
      <span className="sr-only">Unavailable</span>
      <span aria-hidden="true">—</span>
    </>
  ) : (
    formatCount(value)
  );
}

export function PublishedTable({ entries, accounts, columns, onOpen }: PublishedTableProps) {
  const [selected, setSelected] = useState<string[]>([]);
  const ids = entries.map(({ post }) => post.id);
  const chosen = ids.filter((id) => selected.includes(id));
  const toggle = (id: string, on: boolean) =>
    setSelected(on ? [...selected, id] : selected.filter((each) => each !== id));
  return (
    <>
      <ul
        aria-label="Published posts"
        className="divide-y divide-border border-t border-border md:hidden"
      >
        {entries.map((entry) => (
          <PublishedCard key={entry.post.id} entry={entry} columns={columns} onOpen={onOpen} />
        ))}
      </ul>
      <div className="hidden md:block">
        <Table aria-label="Published posts" bare className="text-sm">
          <PublishedHead
            columns={columns}
            state={selectionState(chosen.length, ids.length)}
            onAll={(on) => setSelected(on ? ids : [])}
          />
          <TableBody>
            {entries.map((entry) => (
              <TableRow key={entry.post.id} className="bg-surface">
                <TableCell className="px-4">
                  <Checkbox
                    aria-label={`Select ${postTitle(entry)}`}
                    checked={selected.includes(entry.post.id)}
                    onCheckedChange={(on) => toggle(entry.post.id, on === true)}
                  />
                </TableCell>
                <TableCell className="max-w-64 min-w-40 px-2 whitespace-normal">
                  <button
                    type="button"
                    onClick={() => onOpen(entry)}
                    className="inline-flex min-h-10 items-center text-left text-base font-semibold wrap-anywhere hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
                  >
                    {postTitle(entry)}
                  </button>
                </TableCell>
                {columns.map((column) => (
                  <TableCell key={column} className="px-2 whitespace-nowrap">
                    <ColumnValue entry={entry} column={column} />
                  </TableCell>
                ))}
                <TableCell className="px-2">
                  <RowActions entry={entry} accounts={accounts} onOpen={onOpen} />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </>
  );
}

function ColumnValue({ entry, column }: { entry: CalendarEntry; column: PublishedColumn }) {
  if (column === 'platform') return <PlatformPills kinds={entry.kinds} />;
  if (column === 'date') return <time dateTime={entry.at}>{formatDateAtTime(entry.at)}</time>;
  return <Count value={metric(entry, column)} />;
}

function RowActions({
  entry,
  accounts,
  onOpen,
}: Pick<PublishedTableProps, 'accounts' | 'onOpen'> & { entry: CalendarEntry }) {
  const title = postTitle(entry);
  const links = entry.post.targets.flatMap((target) => {
    const kind = accounts.find(({ id }) => id === target.channelConnectionId)?.kind;
    return kind && target.permalink?.startsWith('https://')
      ? [{ id: target.id, kind, href: target.permalink }]
      : [];
  });
  return (
    <div className="flex items-center justify-end gap-1">
      <button
        type="button"
        aria-label={`Open ${title}`}
        onClick={() => onOpen(entry)}
        className="grid size-8 place-items-center rounded-md text-text-secondary hover:bg-neutral-soft focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
      >
        <Pencil aria-hidden="true" size={16} strokeWidth={1.75} />
      </button>
      <RowActionsMenu label={`Actions for ${title}`}>
        <DropdownMenuItem onSelect={() => onOpen(entry)}>View details</DropdownMenuItem>
        {links.map(({ id, kind, href }) => (
          <DropdownMenuItem key={id} asChild>
            <a href={href} target="_blank" rel="noopener noreferrer">
              View on {networkNames[kind]}
            </a>
          </DropdownMenuItem>
        ))}
      </RowActionsMenu>
    </div>
  );
}

function PublishedCard({
  entry,
  columns,
  onOpen,
}: Pick<PublishedTableProps, 'columns' | 'onOpen'> & { entry: CalendarEntry }) {
  const stats = columns.filter((column) => !['platform', 'date'].includes(column));
  return (
    <li className="space-y-3 p-4">
      <button
        type="button"
        onClick={() => onOpen(entry)}
        className="text-left text-base font-semibold wrap-anywhere hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
      >
        {postTitle(entry)}
      </button>
      <div className="flex flex-wrap items-center gap-2">
        {columns.includes('platform') ? <PlatformPills kinds={entry.kinds} /> : null}
        {columns.includes('date') ? (
          <time dateTime={entry.at} className="text-sm text-text-muted">
            {formatDateAtTime(entry.at)}
          </time>
        ) : null}
      </div>
      <dl className="grid grid-cols-2 gap-2 text-sm">
        {stats.map((column) => (
          <div key={column} className="flex justify-between gap-2">
            <dt className="text-text-muted">{publishedColumnLabels[column]}</dt>
            <dd className="tabular-nums">
              <Count value={metric(entry, column)} />
            </dd>
          </div>
        ))}
      </dl>
    </li>
  );
}

function selectionState(chosen: number, total: number) {
  if (chosen === 0) return false;
  return chosen === total ? true : 'indeterminate';
}

function PublishedHead({
  columns,
  state,
  onAll,
}: {
  columns: PublishedColumn[];
  state: boolean | 'indeterminate';
  onAll: (on: boolean) => void;
}) {
  return (
    <TableHeader className="bg-surface-muted">
      <TableRow className="hover:bg-transparent">
        <TableHead className="w-10 px-4">
          <Checkbox
            aria-label="Select all posts"
            checked={state}
            onCheckedChange={(on) => onAll(on === true)}
          />
        </TableHead>
        <TableHead className={headClass}>Post name</TableHead>
        {columns.map((column) => (
          <TableHead key={column} className={headClass}>
            {publishedColumnLabels[column]}
          </TableHead>
        ))}
        <TableHead className={`${headClass} text-right`}>Actions</TableHead>
      </TableRow>
    </TableHeader>
  );
}
