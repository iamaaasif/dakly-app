'use client';

import Link from 'next/link';

import type { AiUsage, AiUsageType, UsageMeter } from '@dakly/contracts/billing';
import { formatCount, formatMoney } from '@dakly/contracts/money';
import { buttonVariants } from '@dakly/ui/button';
import { Card } from '@dakly/ui/card';
import { cn } from '@dakly/ui/cn';
import { QueryError } from '@dakly/ui/query-error';
import { Skeleton } from '@dakly/ui/skeleton';

import { useAiUsage, usePlanOverview } from '../api/plan-overview';
import { useWalletBalances } from '../api/wallet-balances';
import { BillingLayout, billingPrimaryAction } from './billing-layout';
import { Meter, UsageBar } from './usage-meters';
import { formatLongDate, formatShortDate } from '@/lib/format-date';

const typeLabels: Record<AiUsageType, string> = {
  chat_reply: 'AI chat replies',
  photo: 'Customer photos read',
  voice: 'Voice notes read',
  ad_photo: 'Ad photos read',
  content: 'AI content drafts',
  answer_polish: 'Answers polished',
  other: 'Other',
};

const capacityKeys = new Set<UsageMeter['key']>(['customers', 'seats']);

export function UsageScreen() {
  const usage = useAiUsage();
  const overview = usePlanOverview();
  const capacity = overview.data?.usage.filter(({ key }) => capacityKeys.has(key)) ?? [];
  return (
    <BillingLayout active="Usage">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-sm font-medium text-text-muted">AI usage</h2>
        <Link
          href="/billing/plans"
          className={cn(buttonVariants({ size: 'sm' }), billingPrimaryAction)}
        >
          Upgrade plan
        </Link>
      </div>
      {usage.isError && (
        <QueryError message="Could not load your AI usage." onRetry={() => void usage.refetch()} />
      )}
      {!usage.isError && !usage.data && <Skeleton className="h-64 w-full" />}
      {usage.data && (
        <>
          <Card className="space-y-2 p-5 shadow-none">
            <h3 className="text-base font-semibold">This billing period</h3>
            <p className="text-sm text-text-muted">
              {formatShortDate(usage.data.periodStart)} – {formatLongDate(usage.data.periodEnd)} ·
              Credits reset each period
            </p>
            <ul className="divide-y divide-border border-t border-border">
              {[...usage.data.credits, ...capacity].map((meter) => (
                <Meter key={meter.key} meter={meter} />
              ))}
            </ul>
            {overview.isError && (
              <QueryError
                message="Could not load your plan limits."
                onRetry={() => void overview.refetch()}
              />
            )}
          </Card>
          <CreditBreakdown usage={usage.data} />
        </>
      )}
      <Messaging />
    </BillingLayout>
  );
}

function CreditBreakdown({ usage }: { usage: AiUsage }) {
  const rows = usage.breakdown.filter(({ type, used }) => used > 0 || type !== 'other');
  const total = rows.reduce((sum, { used }) => sum + used, 0);
  return (
    <Card className="space-y-2 p-5 shadow-none">
      <h3 className="text-base font-semibold">Where AI credits went</h3>
      <p className="text-sm text-text-muted">
        A photo or voice note uses one chat credit when the AI reads it.
      </p>
      {total === 0 ? (
        <p className="border-t border-border pt-3 text-sm text-text-muted">
          No credits used yet this period.
        </p>
      ) : (
        <ul className="divide-y divide-border border-t border-border">
          {rows.map(({ type, used }) => (
            <li
              key={type}
              className="grid items-center gap-x-4 gap-y-2 py-3 text-sm sm:grid-cols-[minmax(0,2fr)_minmax(64px,3fr)_minmax(105px,auto)]"
            >
              <span className="font-medium">{typeLabels[type]}</span>
              <UsageBar
                value={used}
                max={total}
                label={`${typeLabels[type]} share`}
                className="bg-action"
              />
              <span className="flex gap-1 text-text-muted tabular-nums sm:justify-end">
                <span>{formatCount(used)}</span>
                <span>· {Math.round((used / total) * 100)}%</span>
              </span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function Messaging() {
  const wallets = useWalletBalances();
  return (
    <Card className="space-y-2 p-5 shadow-none">
      <h2 className="text-base font-semibold">Messaging</h2>
      {wallets.isError && (
        <QueryError
          message="Could not load messaging balances."
          onRetry={() => void wallets.refetch()}
        />
      )}
      {!wallets.isError && !wallets.data && <Skeleton className="h-14 w-full" />}
      {wallets.data && (
        <dl className="divide-y divide-border border-t border-border text-sm">
          <div className="flex items-center justify-between gap-4 py-3">
            <dt>SMS balance</dt>
            <dd className="font-semibold">{formatCount(wallets.data.smsCredits)} SMS</dd>
          </div>
          <div className="flex items-center justify-between gap-4 pt-3">
            <dt>WhatsApp balance</dt>
            <dd className="font-semibold">{formatMoney(wallets.data.whatsappPoisha)}</dd>
          </div>
        </dl>
      )}
    </Card>
  );
}
