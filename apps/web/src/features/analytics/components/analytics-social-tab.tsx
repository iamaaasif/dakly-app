import { ChevronRight, Share2 } from 'lucide-react';
import Link from 'next/link';

import type { AnalyticsSocialPostRow, AnalyticsView } from '@dakly/contracts/analytics';
import { formatCount } from '@dakly/contracts/money';
import { Card } from '@dakly/ui/card';
import { cn } from '@dakly/ui/cn';
import { EmptyState } from '@dakly/ui/empty-state';
import { QueryError } from '@dakly/ui/query-error';
import { Skeleton } from '@dakly/ui/skeleton';

import { useAnalyticsSocialPosts } from '../api/analytics-overview';
import { BanglaLine } from '@/components/bangla-line';
import { formatShortDate } from '@/lib/format-date';

const networkLabels = { facebook: 'Facebook', instagram: 'Instagram' } as const;

export function AnalyticsSocialTab({ view, timeZone }: { view: AnalyticsView; timeZone: string }) {
  const query = useAnalyticsSocialPosts(view.period);
  if (query.isPending)
    return <Skeleton role="status" aria-label="Loading social posts" className="h-64 w-full" />;
  if (query.error)
    return (
      <QueryError
        message={query.error.message}
        onRetry={() => query.refetch()}
        retryLabel="Retry social posts"
      />
    );
  const { posts, totals } = query.data;
  const mostReach = Math.max(1, ...posts.map((post) => post.reach ?? 0));
  return (
    <Card className="space-y-2">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold">Social posts</h2>
          <p className="text-text-muted">Ranked by how many people saw them.</p>
        </div>
        <Link
          href="/social/posts"
          className="inline-flex min-h-10 shrink-0 items-center gap-1 font-medium text-action hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
        >
          See all posts
          <ChevronRight aria-hidden="true" size={16} />
        </Link>
      </div>
      <p className="text-sm text-text-muted">
        {formatCount(totals.reach)} people reached · {formatCount(totals.reactions)} reactions
      </p>
      {posts.length === 0 ? (
        <EmptyState
          icon={Share2}
          title="No posts published"
          description={
            <>
              No post was published in this period. Create one from Social posts.
              <BanglaLine>এই সময়ে কোনো পোস্ট প্রকাশ হয়নি। সোশ্যাল পোস্ট থেকে একটি তৈরি করুন।</BanglaLine>
            </>
          }
          className="py-10"
        />
      ) : (
        <ul aria-label="Social posts" className="divide-y divide-border">
          {posts.map((post) => (
            <PostRow key={post.id} post={post} mostReach={mostReach} timeZone={timeZone} />
          ))}
        </ul>
      )}
      <p className="pt-2 text-sm text-text-muted">
        Facebook and Instagram update these numbers for up to 2 days. Orders linked to tracked posts
        are included in Money from marketing.
      </p>
    </Card>
  );
}

function PostRow({
  post,
  mostReach,
  timeZone,
}: {
  post: AnalyticsSocialPostRow;
  mostReach: number;
  timeZone: string;
}) {
  const share = Math.max(2, Math.round(((post.reach ?? 0) / mostReach) * 100));
  const where = post.networks.map((network) => networkLabels[network]).join(' + ');
  return (
    <li className="flex flex-col gap-3 py-4 md:flex-row md:items-center md:justify-between">
      <div className="min-w-0 flex-1">
        <p className="truncate font-medium">{post.caption}</p>
        <span aria-hidden className="mt-2 block h-1.5 max-w-xl rounded-full bg-surface-muted">
          <span className="block h-1.5 rounded-full bg-primary" style={{ width: `${share}%` }} />
        </span>
        <p className="mt-1 text-sm text-text-muted">
          {where} · {formatShortDate(post.publishedAt, timeZone)}
        </p>
      </div>
      <dl className="grid grid-cols-2 gap-3 text-sm md:grid-cols-4 md:text-right md:whitespace-nowrap">
        <Figure label="Reached" value={countOrDash(post.reach)} primary />
        <Figure label="Reactions" value={countOrDash(post.reactions)} />
        <Figure label="Link taps" value={countOrDash(post.linkTaps)} />
        <Figure label="Result" value="—" />
      </dl>
    </li>
  );
}

function Figure({ label, value, primary }: { label: string; value: string; primary?: boolean }) {
  return (
    <div className={cn('min-w-0', primary && 'col-span-2 md:col-span-1')}>
      <dt className="text-text-muted">{label}</dt>
      <dd
        className={cn('font-semibold wrap-anywhere tabular-nums', primary && 'text-xl md:text-sm')}
      >
        {value}
      </dd>
    </div>
  );
}

const countOrDash = (value: number | null) => (value === null ? '—' : formatCount(value));
