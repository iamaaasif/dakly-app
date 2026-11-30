'use client';
import { Search, X } from 'lucide-react';
import { useEffect, useState } from 'react';

import type { CampaignListQuery } from '@dakly/contracts/campaigns';
import { Input } from '@dakly/ui/input';
import { Label } from '@dakly/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@dakly/ui/select';
import { TableToolbar } from '@dakly/ui/table';

import type { CampaignColumn } from '../campaign-columns';
import { campaignChannelLabels, campaignStatusLabels } from '../campaign-labels';
import { campaignsHref } from '../campaigns-query';
import { CampaignColumnsMenu } from './campaign-columns-menu';
import { useSearchAsYouType } from '@/lib/use-search-as-you-type';
import { useUrlRouter } from '@/lib/use-url-query';

const everything = 'all';

export function CampaignFilters({
  query,
  columns,
}: {
  query: CampaignListQuery;
  columns: CampaignColumn[];
}) {
  const router = useUrlRouter();
  const visit = (change: Partial<CampaignListQuery>) =>
    router.push(campaignsHref(query, columns, change));
  return (
    <TableToolbar className="gap-3 p-4">
      <CampaignSearch query={query} columns={columns} />
      <FilterSelect
        label="Channel"
        empty="Any channel"
        value={query.channel}
        options={campaignChannelLabels}
        onChange={(channel) => visit({ channel: channel as CampaignListQuery['channel'] })}
      />
      <FilterSelect
        label="Status"
        empty="Any status"
        value={query.status}
        options={campaignStatusLabels}
        onChange={(status) => visit({ status: status as CampaignListQuery['status'] })}
      />
      <div className="ml-auto">
        <CampaignColumnsMenu query={query} columns={columns} />
      </div>
    </TableToolbar>
  );
}

function CampaignSearch({
  query,
  columns,
}: {
  query: CampaignListQuery;
  columns: CampaignColumn[];
}) {
  const router = useUrlRouter();
  const [typed, setTyped] = useState(query.search ?? '');
  useSearchAsYouType(typed, query.search, (search) =>
    router.replace(campaignsHref(query, columns, { search })),
  );
  // Back and Forward change the address; the box follows it.
  useEffect(() => setTyped(query.search ?? ''), [query.search]);
  return (
    <div role="search" className="relative min-w-0 flex-1 basis-56 lg:max-w-80">
      <Label htmlFor="campaign-search" className="sr-only">
        Search campaigns
      </Label>
      <Search
        aria-hidden="true"
        size={16}
        className="pointer-events-none absolute top-3 left-3 text-text-subtle"
      />
      <Input
        id="campaign-search"
        type="search"
        value={typed}
        onChange={(event) => setTyped(event.target.value)}
        placeholder="Search campaigns..."
        className="pl-9 [&::-webkit-search-cancel-button]:hidden"
      />
      {typed ? (
        <button
          type="button"
          aria-label="Clear search"
          onClick={() => setTyped('')}
          className="absolute top-0 right-0 flex size-10 items-center justify-center text-text-muted hover:text-text focus-visible:outline-2 focus-visible:outline-focus"
        >
          <X aria-hidden="true" size={16} strokeWidth={1.75} />
        </button>
      ) : null}
    </div>
  );
}

function FilterSelect({
  label,
  empty,
  value,
  options,
  onChange,
}: {
  label: string;
  empty: string;
  value: string | undefined;
  options: Record<string, string>;
  onChange: (value: string | undefined) => void;
}) {
  return (
    <Select
      value={value ?? everything}
      onValueChange={(next) => onChange(next === everything ? undefined : next)}
    >
      <SelectTrigger aria-label={label} className="w-40">
        <SelectValue />
      </SelectTrigger>
      <SelectContent position="popper" align="start">
        <SelectItem value={everything}>{empty}</SelectItem>
        {Object.entries(options).map(([id, text]) => (
          <SelectItem key={id} value={id}>
            {text}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
