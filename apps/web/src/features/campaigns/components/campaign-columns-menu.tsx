'use client';
import { Columns3 } from 'lucide-react';

import type { CampaignListQuery } from '@dakly/contracts/campaigns';
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from '@dakly/ui/dropdown-menu';

import { type CampaignColumn, campaignColumnLabels, campaignColumns } from '../campaign-columns';
import { campaignsHref } from '../campaigns-query';
import { useUrlRouter } from '@/lib/use-url-query';

export function CampaignColumnsMenu({
  query,
  columns,
}: {
  query: CampaignListQuery;
  columns: CampaignColumn[];
}) {
  const router = useUrlRouter();
  const choose = (column: CampaignColumn, on: boolean) => {
    const chosen = campaignColumns.filter((each) =>
      each === column ? on : columns.includes(each),
    );
    router.replace(campaignsHref(query, chosen, { cursor: query.cursor }));
  };
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label="Columns"
        className="grid size-10 shrink-0 place-items-center rounded-md border border-input-border bg-surface text-text-secondary transition-colors hover:bg-surface-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
      >
        <Columns3 aria-hidden="true" size={18} strokeWidth={1.75} />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-52 p-2">
        {campaignColumns.map((column) => (
          <DropdownMenuCheckboxItem
            key={column}
            checked={columns.includes(column)}
            onCheckedChange={(on) => choose(column, on)}
          >
            {campaignColumnLabels[column]}
          </DropdownMenuCheckboxItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
