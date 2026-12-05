'use client';

import { Plus, Target } from 'lucide-react';
import Link from 'next/link';

import type { CampaignListQuery, CampaignListResponse } from '@dakly/contracts/campaigns';
import { formatCount } from '@dakly/contracts/money';
import { Button } from '@dakly/ui/button';
import { cn } from '@dakly/ui/cn';
import { EmptyState } from '@dakly/ui/empty-state';
import { Skeleton } from '@dakly/ui/skeleton';
import { TableCard, TableFooter } from '@dakly/ui/table';

import { useCampaignStatusCounts } from '../api/campaign-status-counts';
import { useCampaigns } from '../api/campaigns';
import type { CampaignColumn } from '../campaign-columns';
import { campaignGoalLabels } from '../campaign-labels';
import {
  campaignsHref,
  parseCampaignsAddress,
  type CampaignsScreenState,
} from '../campaigns-query';
import { CampaignFilters } from './campaign-filters';
import { CampaignTable } from './campaign-table';
import { CampaignTabs } from './campaign-tabs';
import { UrlLink } from '@/components/url-link';
import { useSessionContext } from '@/lib/session-context';
import { usePageTrail } from '@/lib/use-page-trail';
import { useUrlQuery, useUrlRouter } from '@/lib/use-url-query';

export function CampaignsScreen(initial: CampaignsScreenState) {
  const { query, columns } = useUrlQuery(initial, parseCampaignsAddress);
  const { data: session } = useSessionContext();
  const campaigns = useCampaigns(query);
  const counts = useCampaignStatusCounts(query);
  const canEdit = session?.currentStore?.canEditCampaigns === true;
  const noCampaignsAtAll = hasNoCampaigns(query, campaigns.data);
  return (
    <main className="space-y-6 p-6 md:p-8">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-page font-bold tracking-tight">Campaigns</h1>
          <p className="mt-2 text-text-muted">Messages you send to a group of customers.</p>
        </div>
        {canEdit && <CreateCampaignLink />}
      </header>
      {noCampaignsAtAll ? (
        <NoCampaigns canEdit={canEdit} />
      ) : (
        <TableCard>
          <CampaignTabs query={query} columns={columns} counts={counts.data} />
          <CampaignFilters key={session?.contextTag} query={query} columns={columns} />
          <CampaignListState
            // A new tab or filter starts its own page trail.
            key={[query.status, query.channel, query.search].join('|')}
            query={query}
            columns={columns}
            campaigns={campaigns}
            total={counts.data?.[query.status ?? 'all']}
            canEdit={canEdit}
          />
        </TableCard>
      )}
    </main>
  );
}

function NoCampaigns({ canEdit }: { canEdit: boolean }) {
  return (
    <div className="rounded-lg border border-border bg-surface">
      <EmptyState
        icon={Target}
        title="No campaign created yet"
        description={
          canEdit
            ? `For your first campaign, choose “${campaignGoalLabels.new_collection}” to tell customers who agreed to hear from you what’s new.`
            : 'Once someone creates a campaign, it will show here.'
        }
        action={canEdit ? <CreateCampaignLink /> : undefined}
        className="py-24"
      />
    </div>
  );
}

function hasNoCampaigns(query: CampaignListQuery, data: CampaignListResponse | undefined) {
  const { search, status, channel, cursor } = query;
  const filtered = [search, status, channel].some(Boolean);
  return data?.items.length === 0 && !cursor && !filtered;
}

function CreateCampaignLink() {
  return (
    <Link
      href="/campaigns/new"
      data-shortcut="new"
      className="inline-flex min-h-10 items-center gap-2 rounded-md bg-action px-4 py-2 font-medium text-on-primary hover:bg-action-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
    >
      <Plus aria-hidden="true" size={16} strokeWidth={1.75} /> Create campaign
    </Link>
  );
}

function CampaignListState({
  query,
  columns,
  campaigns,
  total,
  canEdit,
}: {
  query: CampaignListQuery;
  columns: CampaignColumn[];
  campaigns: ReturnType<typeof useCampaigns>;
  total: number | undefined;
  canEdit: boolean;
}) {
  const router = useUrlRouter();
  const trail = usePageTrail(query.cursor, (cursor) =>
    router.push(campaignsHref(query, columns, { cursor })),
  );
  if (campaigns.isPending)
    return (
      <div role="status" className="p-4">
        <span className="sr-only">Loading campaigns</span>
        <Skeleton className="h-40 w-full" />
      </div>
    );
  if (campaigns.isError)
    return (
      <div role="alert" className="space-y-3 p-4">
        <p>{campaigns.error.message}</p>
        <Button variant="secondary" onClick={() => void campaigns.refetch()}>
          Try again
        </Button>
      </div>
    );
  const { items, nextCursor } = campaigns.data;
  return (
    <section
      className={cn('transition-opacity', campaigns.isPlaceholderData && 'opacity-60')}
      aria-busy={campaigns.isPlaceholderData}
      aria-label="Campaign list"
    >
      {items.length ? (
        <>
          <CampaignTable campaigns={items} columns={columns} canEdit={canEdit} />
          <CampaignPager
            shown={items.length}
            total={total}
            limit={query.limit}
            trail={trail}
            nextCursor={nextCursor}
          />
        </>
      ) : (
        <NoMatch cursor={query.cursor} href={noMatchHref(query, columns)} />
      )}
    </section>
  );
}

function CampaignPager({
  shown,
  total,
  limit,
  trail,
  nextCursor,
}: {
  shown: number;
  total: number | undefined;
  limit: number;
  trail: ReturnType<typeof usePageTrail<string>>;
  nextCursor: string | null;
}) {
  // Without the total, the last page seen is as far as the count can honestly go.
  const pageCount =
    total === undefined ? trail.page + (nextCursor ? 1 : 0) : Math.ceil(total / limit);
  return (
    <TableFooter
      summary={
        total === undefined
          ? `Showing ${formatCount(shown)}`
          : `Showing ${formatCount(shown)} of ${formatCount(total)}`
      }
      page={trail.page}
      pageCount={Math.max(pageCount, trail.page)}
      onPrevious={trail.previous}
      onNext={() => nextCursor && trail.next(nextCursor)}
    />
  );
}

function noMatchHref(query: CampaignListQuery, columns: CampaignColumn[]) {
  const clearAll = { status: undefined, channel: undefined, search: undefined };
  return campaignsHref(query, columns, query.cursor ? { cursor: undefined } : clearAll);
}

// Past the last page the way back is the first page with the filters kept; otherwise it clears them.
function NoMatch({ cursor, href }: { cursor: string | undefined; href: string }) {
  return (
    <div role="status">
      <EmptyState
        icon={Target}
        title={cursor ? 'This page has no campaigns' : 'No campaigns match'}
        description={
          cursor
            ? 'Go back to the first page to see current results.'
            : 'Try another name or clear the filters.'
        }
        action={
          <UrlLink
            href={href}
            className="inline-flex min-h-10 items-center text-action underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
          >
            {cursor ? 'First page' : 'Clear filters'}
          </UrlLink>
        }
        className="py-16"
      />
    </div>
  );
}
