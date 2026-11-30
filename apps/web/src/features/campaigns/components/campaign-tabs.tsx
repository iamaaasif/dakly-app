'use client';
import type { CampaignListQuery, CampaignStatus } from '@dakly/contracts/campaigns';
import { formatCount } from '@dakly/contracts/money';
import { TabCount, Tabs, TabsList, TabsTrigger } from '@dakly/ui/tabs';

import type { CampaignColumn } from '../campaign-columns';
import { campaignsHref } from '../campaigns-query';
import { useUrlRouter } from '@/lib/use-url-query';

type Counts = Record<CampaignStatus | 'all', number>;

const tabs: { value: CampaignStatus | 'all'; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'scheduled', label: 'Scheduled' },
  { value: 'paused', label: 'Paused' },
  { value: 'sent', label: 'Sent' },
  { value: 'draft', label: 'Drafts' },
  { value: 'cancelled', label: 'Cancelled' },
];

export function CampaignTabs({
  query,
  columns,
  counts,
}: {
  query: CampaignListQuery;
  columns: CampaignColumn[];
  counts: Counts | undefined;
}) {
  const router = useUrlRouter();
  return (
    <Tabs
      value={query.status ?? 'all'}
      onValueChange={(value) =>
        router.push(
          campaignsHref(query, columns, {
            status: value === 'all' ? undefined : (value as CampaignStatus),
          }),
        )
      }
    >
      <TabsList aria-label="Campaign status" className="px-4">
        {tabs.map(({ value, label }) => (
          <TabsTrigger key={value} value={value}>
            {label}
            {counts ? <TabCount>{formatCount(counts[value])}</TabCount> : null}
          </TabsTrigger>
        ))}
      </TabsList>
    </Tabs>
  );
}
