'use client';

import { Zap } from 'lucide-react';
import Link from 'next/link';

import type { PlanOverview } from '@dakly/contracts/billing';
import { formatCount, formatMoney } from '@dakly/contracts/money';
import { Badge, type BadgeProps } from '@dakly/ui/badge';
import { buttonVariants } from '@dakly/ui/button';
import { Card } from '@dakly/ui/card';
import { cn } from '@dakly/ui/cn';
import { QueryError } from '@dakly/ui/query-error';
import { Skeleton } from '@dakly/ui/skeleton';

import { usePlanOverview } from '../api/plan-overview';
import { BillingLayout, billingPrimaryAction } from './billing-layout';
import { CancelPlan } from './cancel-plan';
import { PaymentHistory } from './payment-history';
import { UsageBar } from './usage-meters';
import { formatLongDate } from '@/lib/format-date';

const statuses: Record<PlanOverview['status'], { label: string; variant: BadgeProps['variant'] }> =
  {
    trialing: { label: 'Free trial', variant: 'info' },
    active: { label: 'Active', variant: 'success' },
    past_due: { label: 'Payment due', variant: 'warning' },
    read_only: { label: 'Read-only', variant: 'danger' },
    cancelled: { label: 'Cancelled', variant: 'neutral' },
  };

export function BillingScreen() {
  const overview = usePlanOverview();
  return (
    <BillingLayout active="Overview">
      {overview.isError && (
        <QueryError message="Could not load your plan." onRetry={() => void overview.refetch()} />
      )}
      {!overview.isError && !overview.data && <Skeleton className="h-64 w-full" />}
      {overview.data && (
        <>
          <PlanSummary overview={overview.data} />
          <Credits overview={overview.data} />
        </>
      )}
      <PaymentHistory />
      {overview.data && <CancelPlan overview={overview.data} />}
    </BillingLayout>
  );
}

function PlanSummary({ overview }: { overview: PlanOverview }) {
  const status = statuses[overview.status];
  const unit = overview.billingCycle === 'monthly' ? 'month' : 'year';
  const date = formatLongDate(overview.periodEnd);
  const renewal =
    overview.renewalMethod === 'bkash_agreement' ? 'bKash auto-pay' : 'Payment link by SMS';
  return (
    <Card className="flex flex-wrap items-center justify-between gap-4 p-5 shadow-none">
      <div className="flex min-w-0 items-center gap-3">
        <span className="bg-action-soft grid size-11 shrink-0 place-items-center rounded-lg text-action">
          <Zap size={19} aria-hidden="true" />
        </span>
        <div className="space-y-1">
          <h2 className="text-base font-semibold">
            {overview.planName} plan{' '}
            <span className="text-sm font-medium text-text-muted">
              · {formatMoney(overview.pricePoisha)} / {unit}
            </span>
          </h2>
          <p className="text-sm text-text-muted">
            {overview.isCancellationScheduled ? `Plan ends ${date}` : `Renews ${date} · ${renewal}`}
          </p>
          {overview.status !== 'active' && <Badge variant={status.variant}>{status.label}</Badge>}
          {!overview.isCancellationScheduled && overview.nextBillPoisha > 0 && (
            <p className="text-xs text-text-muted">
              Next bill {formatMoney(overview.nextBillPoisha)} including VAT
            </p>
          )}
        </div>
      </div>
      <Link
        href="/billing/plans"
        className={cn(buttonVariants({ size: 'sm' }), billingPrimaryAction)}
      >
        Upgrade plan
      </Link>
    </Card>
  );
}

function Credits({ overview }: { overview: PlanOverview }) {
  const meter = overview.usage.find(({ key }) => key === 'ai_conversation');
  return (
    <Card className="space-y-3 p-5 shadow-none">
      <div className="flex justify-between gap-3">
        <h2 className="text-base font-semibold">AI chat credits left</h2>
        <Link
          href="/billing/usage"
          className="shrink-0 text-sm font-medium underline underline-offset-2"
        >
          See usage
        </Link>
      </div>
      {meter ? (
        <>
          <p className="text-3xl leading-none font-bold tabular-nums">
            {formatCount(Math.max(0, meter.allowance - meter.used))}
          </p>
          <p className="text-sm text-text-muted">
            From your plan · resets {formatLongDate(overview.periodEnd)}
          </p>
          <UsageBar
            value={meter.used}
            max={meter.allowance}
            label="AI chat credits used"
            className="bg-action"
          />
        </>
      ) : (
        <p className="text-sm text-text-muted">Your plan does not include AI chat credits.</p>
      )}
    </Card>
  );
}
