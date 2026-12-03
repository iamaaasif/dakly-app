'use client';
import { CalendarCheck } from 'lucide-react';
import Link from 'next/link';

import {
  followUpQueueBuckets,
  followUpQueueQuerySchema,
  type FollowUpQueueItem,
  type FollowUpQueueQuery,
} from '@dakly/contracts/customer-follow-up-queue';
import { buttonVariants } from '@dakly/ui/button';
import { Card } from '@dakly/ui/card';
import { EmptyState } from '@dakly/ui/empty-state';
import { PageHeader } from '@dakly/ui/page-header';
import { QueryError } from '@dakly/ui/query-error';
import { Tabs, TabsList, TabsTrigger } from '@dakly/ui/tabs';

import { useFollowUpQueue } from '../api/follow-up-queue';
import { RowsSkeleton } from './profile-parts';
import { UrlLink } from '@/components/url-link';
import { formatCalendarDate, formatTime } from '@/lib/format-date';
import { useUrlQuery, useUrlRouter } from '@/lib/use-url-query';

const labels: Record<FollowUpQueueQuery['bucket'], string> = {
  today: 'Due today',
  overdue: 'Overdue',
  upcoming: 'Upcoming',
};
const empty: Record<FollowUpQueueQuery['bucket'], string> = {
  today: 'No follow-ups due today',
  overdue: 'No overdue follow-ups',
  upcoming: 'No upcoming follow-ups',
};

export function FollowUpQueueScreen({ initial }: { initial: FollowUpQueueQuery }) {
  const router = useUrlRouter();
  const query = useUrlQuery(
    initial,
    (raw) =>
      followUpQueueQuerySchema.safeParse({ bucket: raw.bucket, cursor: raw.cursor }).data ??
      initial,
  );
  const tasks = useFollowUpQueue(query);
  return (
    <main className="mx-auto max-w-7xl space-y-4 p-4 md:p-8">
      <PageHeader
        title="Follow-ups"
        actions={
          <Link href="/customers" className="text-sm text-action">
            All customers
          </Link>
        }
      />
      <Tabs value={query.bucket} onValueChange={(bucket) => router.push(queueHref(bucket))}>
        <TabsList aria-label="Follow-up dates">
          {followUpQueueBuckets.map((bucket) => (
            <TabsTrigger key={bucket} value={bucket}>
              {labels[bucket]}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>
      <QueueResults result={tasks} query={query} />
    </main>
  );
}

function QueueResults({
  result,
  query,
}: {
  result: ReturnType<typeof useFollowUpQueue>;
  query: FollowUpQueueQuery;
}) {
  if (result.error)
    return (
      <QueryError
        message={result.error.message}
        onRetry={() => void result.refetch()}
        retryLabel="Retry"
      />
    );
  if (result.isPending) return <RowsSkeleton label="Loading follow-ups" />;
  if (!result.data.items.length)
    return <EmptyState icon={CalendarCheck} title={empty[query.bucket]} className="py-16" />;
  return (
    <>
      <ul className="space-y-2">
        {result.data.items.map((item) => (
          <li key={item.id}>
            <QueueCard item={item} timeZone={result.data.timeZone} />
          </li>
        ))}
      </ul>
      <nav aria-label="Follow-up pages" className="flex flex-wrap gap-2">
        {query.cursor ? (
          <UrlLink
            href={queueHref(query.bucket)}
            className={buttonVariants({ variant: 'secondary' })}
          >
            First page
          </UrlLink>
        ) : null}
        {result.data.nextCursor ? (
          <UrlLink
            href={queueHref(query.bucket, result.data.nextCursor)}
            className={buttonVariants({ variant: 'secondary' })}
          >
            Next page
          </UrlLink>
        ) : null}
      </nav>
    </>
  );
}

function QueueCard({ item, timeZone }: { item: FollowUpQueueItem; timeZone: string }) {
  const due = item.dueAt
    ? `${formatCalendarDate(item.dueAt, timeZone)} at ${formatTime(item.dueAt, timeZone)}`
    : 'No due date';
  return (
    <Card className="flex flex-wrap items-center justify-between gap-3 p-3 sm:p-4">
      <div className="min-w-0">
        <p className="font-medium break-words">{item.title}</p>
        <p className="text-sm break-words text-text-muted">
          {item.customerName ?? 'Unnamed customer'}
        </p>
        <p className="text-sm text-text-muted">
          {due} · {item.assigneeName ?? 'Unassigned'}
        </p>
      </div>
      <Link
        href={`/customers/${item.contactId}?tab=activity`}
        className={buttonVariants({ variant: 'secondary', size: 'sm' })}
      >
        Open customer
      </Link>
    </Card>
  );
}

function queueHref(bucket: string, cursor?: string) {
  const params = new URLSearchParams({ bucket });
  if (cursor) params.set('cursor', cursor);
  return `/customers/follow-ups?${params}`;
}
