'use client';

import { Sparkles } from 'lucide-react';
import Link from 'next/link';

import type { AiUsage, AiUsageType, UsageMeter } from '@dakly/contracts/billing';
import { formatCount, formatMoney } from '@dakly/contracts/money';
import { buttonVariants } from '@dakly/ui/button';
import { Card } from '@dakly/ui/card';
import { cn } from '@dakly/ui/cn';
import { EmptyState } from '@dakly/ui/empty-state';
import { QueryError } from '@dakly/ui/query-error';
import { Skeleton } from '@dakly/ui/skeleton';

import { useAiUsage, usePlanOverview } from '../api/plan-overview';
import { useWalletBalances } from '../api/wallet-balances';
import { useCanChangeBilling } from '../billing-data';
import { BillingLayout, billingPrimaryAction } from './billing-layout';
import { Meter, UsageBar } from './usage-meters';
import { BanglaLine } from '@/components/bangla-line';
import { formatLongDate } from '@/lib/format-date';
import { smsAvailable } from '@/lib/messaging-channels';

const labels = [
  'Chat replies',
  'Social posts',
  'Campaign messages',
  'Segments and insights',
  'Other',
] as const;
const categories: Record<AiUsageType | 'campaign' | 'segments', (typeof labels)[number]> = {
  chat_reply: 'Chat replies',
  photo: 'Chat replies',
  voice: 'Chat replies',
  ad_photo: 'Other',
  content: 'Social posts',
  answer_polish: 'Other',
  campaign: 'Campaign messages',
  segments: 'Segments and insights',
  other: 'Other',
};

const capacityKeys = new Set<UsageMeter['key']>(['customers', 'seats', 'automations']);

function creditMeter({ planAllowance, fromPlan }: AiUsage['aiCredits']): UsageMeter {
  return { key: 'ai_credits', used: planAllowance - fromPlan, allowance: planAllowance };
}

export function UsageScreen() {
  const usage = useAiUsage();
  const overview = usePlanOverview();
  const canEdit = useCanChangeBilling(overview.data?.status);
  const capacity = overview.data?.usage.filter(({ key }) => capacityKeys.has(key)) ?? [];
  return (
    <BillingLayout active="Usage">
      <UsageActions resetAt={usage.data?.periodEnd} canEdit={canEdit} />
      {usage.isError && (
        <QueryError message="Could not load your AI usage." onRetry={() => void usage.refetch()} />
      )}
      {!usage.isError && !usage.data && <Skeleton className="h-64 w-full" />}
      {usage.data && (
        <>
          <Card className="space-y-2 p-5 shadow-none">
            <h2 className="text-base font-semibold">This billing period</h2>
            <ul className="divide-y divide-border border-t border-border">
              {[creditMeter(usage.data.aiCredits), ...capacity].map((meter) => (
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

function UsageActions({ resetAt, canEdit }: { resetAt?: string; canEdit: boolean }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <p className="text-sm text-text-muted">
        {resetAt && `Resets ${formatLongDate(resetAt)}. `}
        Need more? Upgrade your plan{canEdit && ' or add AI credits'}.
      </p>
      <div className="flex flex-wrap gap-2">
        <Link
          href="/billing/plans"
          className={cn(buttonVariants({ size: 'sm' }), billingPrimaryAction)}
        >
          {canEdit ? 'Upgrade plan' : 'View plans'}
        </Link>
        {canEdit && (
          <Link
            href="/billing#add-ai-credits"
            className={buttonVariants({ size: 'sm', variant: 'secondary' })}
          >
            Add AI credits
          </Link>
        )}
      </div>
    </div>
  );
}

function CreditBreakdown({ usage }: { usage: AiUsage }) {
  const rows = labels.map((label) => ({
    label,
    reported:
      !['Campaign messages', 'Segments and insights'].includes(label) ||
      usage.breakdown.some((entry) => categories[entry.type] === label),
    used: usage.breakdown.reduce(
      (sum, entry) => ((categories[entry.type] ?? 'Other') === label ? sum + entry.used : sum),
      0,
    ),
  }));
  const total = rows.reduce((sum, { used }) => sum + used, 0);
  return (
    <Card className="space-y-2 p-5 shadow-none">
      <h3 className="text-base font-semibold">Where AI credits went</h3>
      {total === 0 ? (
        <EmptyState
          icon={Sparkles}
          title="No credits used yet"
          description={
            <>
              No credits used yet this period.
              <BanglaLine>এই সময়ে এখনো কোনো ক্রেডিট খরচ হয়নি।</BanglaLine>
            </>
          }
          className="border-t border-border py-8"
        />
      ) : (
        <ul className="divide-y divide-border border-t border-border">
          {rows.map(({ label, used, reported }) => (
            <li
              key={label}
              className="grid items-center gap-x-4 gap-y-2 py-3 text-sm sm:grid-cols-[minmax(0,2fr)_minmax(64px,3fr)_minmax(105px,auto)]"
            >
              <span className="font-medium">{label}</span>
              {reported && (
                <UsageBar
                  value={used}
                  max={total}
                  label={`${label} share`}
                  className="bg-primary"
                />
              )}
              {reported ? (
                <span className="flex gap-1 text-text-muted tabular-nums sm:justify-end">
                  <span>{formatCount(used)}</span>
                  <span>· {Math.round((used / total) * 100)}%</span>
                </span>
              ) : (
                <span className="text-text-muted sm:col-span-2 sm:text-right">Unavailable</span>
              )}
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
          {smsAvailable && (
            <div className="flex items-center justify-between gap-4 py-3">
              <dt>SMS balance</dt>
              <dd className="font-semibold">{formatCount(wallets.data.smsCredits)} SMS</dd>
            </div>
          )}
          <div className="flex items-center justify-between gap-4 pt-3">
            <dt>WhatsApp balance</dt>
            <dd className="font-semibold">{formatMoney(wallets.data.whatsappPoisha)}</dd>
          </div>
        </dl>
      )}
    </Card>
  );
}
