'use client';

import Link from 'next/link';

import type { AiUsage, AiUsageType } from '@dakly/contracts/billing';
import { formatCount } from '@dakly/contracts/money';
import { buttonVariants } from '@dakly/ui/button';
import { Card } from '@dakly/ui/card';
import { PageHeader } from '@dakly/ui/page-header';
import { QueryError } from '@dakly/ui/query-error';
import { Skeleton } from '@dakly/ui/skeleton';

import { useAiUsage } from '../api/plan-overview';
import { Meter } from './usage-meters';
import { formatLongDate, formatShortDate } from '@/lib/format-date';

const typeLabels: Record<AiUsageType, string> = {
  chat_reply: 'AI chat replies',
  photo: 'Customer photos read',
  voice: 'Voice notes read',
  ad_photo: 'Ad photos read',
  content: 'AI content drafts',
  answer_polish: 'Answers polished',
  ask: 'Ask Dakly AI answers',
  khata_scan: 'Khata pages read',
  other: 'Other',
};

export function UsageScreen() {
  const usage = useAiUsage();
  return (
    <main className="space-y-6 p-4 md:p-8">
      <PageHeader
        title="AI usage"
        description="How many AI credits you have used and have left this billing period."
        actions={
          <Link href="/billing" className={buttonVariants({ variant: 'secondary' })}>
            Plan and billing
          </Link>
        }
      />
      {usage.isError && (
        <QueryError message="Could not load your AI usage." onRetry={() => void usage.refetch()} />
      )}
      {!usage.isError && !usage.data && <Skeleton className="h-64 w-full" />}
      {usage.data && <Usage usage={usage.data} />}
    </main>
  );
}

function Usage({ usage }: { usage: AiUsage }) {
  const rows = usage.breakdown.filter(({ type, used }) => used > 0 || type !== 'other');
  const total = rows.reduce((sum, { used }) => sum + used, 0);
  return (
    <>
      <Card className="space-y-5">
        <div className="space-y-1">
          <h2 className="text-lg font-semibold">Credits this billing period</h2>
          <p className="text-sm text-text-muted">
            {formatShortDate(usage.periodStart)} – {formatLongDate(usage.periodEnd)} · Credits reset
            each period
          </p>
        </div>
        <div className="grid gap-x-8 gap-y-6 md:grid-cols-2">
          {usage.credits.map((credit) => (
            <Meter key={credit.key} meter={credit} />
          ))}
        </div>
      </Card>
      <Card className="space-y-4">
        <div className="space-y-1">
          <h2 className="text-lg font-semibold">What the credits went on</h2>
          <p className="text-sm text-text-muted">
            A photo or voice note a customer sends uses one chat credit when the AI reads it.
          </p>
        </div>
        {total === 0 ? (
          <p className="text-sm text-text-muted">No credits used yet this period.</p>
        ) : (
          <ul className="divide-y divide-border">
            {rows.map(({ type, used }) => (
              <li key={type} className="flex items-center justify-between gap-3 py-3">
                <span>{typeLabels[type]}</span>
                <span className="font-semibold">{formatCount(used)}</span>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </>
  );
}
