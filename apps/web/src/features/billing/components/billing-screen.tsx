'use client';

import Link from 'next/link';

import type { PlanOverview } from '@dakly/contracts/billing';
import { formatMoney } from '@dakly/contracts/money';
import { Badge, type BadgeProps } from '@dakly/ui/badge';
import { buttonVariants } from '@dakly/ui/button';
import { Card } from '@dakly/ui/card';
import { PageHeader } from '@dakly/ui/page-header';
import { QueryError } from '@dakly/ui/query-error';
import { Skeleton } from '@dakly/ui/skeleton';

import { usePlanCatalogue, usePlanOverview } from '../api/plan-overview';
import { CancelPlan } from './cancel-plan';
import { PlanGrid } from './plan-grid';
import { UsageMeters } from './usage-meters';
import { formatLongDate, formatShortDate } from '@/lib/format-date';

const statusLabels: Record<
  PlanOverview['status'],
  { label: string; variant: BadgeProps['variant'] }
> = {
  trialing: { label: 'Free trial', variant: 'info' },
  active: { label: 'Active', variant: 'success' },
  past_due: { label: 'Payment due', variant: 'warning' },
  read_only: { label: 'Read-only', variant: 'danger' },
  cancelled: { label: 'Cancelled', variant: 'neutral' },
};

const renewalLabels: Record<PlanOverview['renewalMethod'], string> = {
  bkash_agreement: 'bKash auto-pay',
  pay_link: 'Payment link by SMS',
};

export function BillingScreen() {
  const overview = usePlanOverview();
  const catalogue = usePlanCatalogue();
  return (
    <main className="space-y-6 p-4 md:p-8">
      <PageHeader
        title="Plan and usage"
        description="Your plan, what you have used and what it costs."
      />
      {overview.isError && (
        <QueryError message="Could not load your plan." onRetry={() => void overview.refetch()} />
      )}
      {!overview.isError && !overview.data && <Skeleton className="h-64 w-full" />}
      {overview.data && (
        <>
          <CurrentPlan overview={overview.data} />
          <Card className="space-y-5">
            <div className="space-y-1">
              <h2 className="text-lg font-semibold">Usage this billing period</h2>
              <p className="text-sm text-text-muted">
                {formatShortDate(overview.data.periodStart)} –{' '}
                {formatLongDate(overview.data.periodEnd)} · AI credits reset each period
              </p>
            </div>
            <UsageMeters meters={overview.data.usage} />
            <Link href="/billing/usage" className={buttonVariants({ variant: 'link' })}>
              See what your AI credits went on
            </Link>
          </Card>
          {catalogue.data ? (
            <PlanGrid
              plans={catalogue.data.plans}
              currentCode={overview.data.planCode}
              pendingPlanName={overview.data.pendingPlanName}
              vatPercent={overview.data.vatRateBasisPoints / 100}
            />
          ) : null}
        </>
      )}
    </main>
  );
}

const cycleUnits = { monthly: 'month', quarterly: 'quarter', yearly: 'year' } as const;
const cycleLabels = { monthly: 'Monthly', quarterly: 'Quarterly', yearly: 'Yearly' } as const;

function CurrentPlan({ overview }: { overview: PlanOverview }) {
  const status = statusLabels[overview.status];
  const cycleUnit = cycleUnits[overview.billingCycle];
  return (
    <Card className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <p className="text-sm text-text-muted">Current plan</p>
          <div className="flex flex-wrap items-center gap-3">
            <h2 className="text-2xl font-bold">{overview.planName}</h2>
            <Badge variant={status.variant}>{status.label}</Badge>
          </div>
          <p className="text-text-muted">
            {formatMoney(overview.pricePoisha)} a {cycleUnit} + VAT
          </p>
        </div>
        <a href="#plans" className={buttonVariants()}>
          Change plan
        </a>
      </div>
      <dl className="grid gap-3 md:grid-cols-3">
        <Fact label="Billing" value={cycleLabels[overview.billingCycle]} />
        <Fact
          label={overview.isCancellationScheduled ? 'Plan ends' : 'Next bill'}
          value={
            overview.isCancellationScheduled
              ? formatLongDate(overview.periodEnd)
              : `${formatMoney(overview.nextBillPoisha)} on ${formatLongDate(overview.periodEnd)}`
          }
        />
        <Fact label="Pays with" value={renewalLabels[overview.renewalMethod]} />
      </dl>
      <CancelPlan overview={overview} />
    </Card>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-md bg-surface-muted p-4">
      <dt className="text-sm text-text-muted">{label}</dt>
      <dd className="mt-1 font-semibold">{value}</dd>
    </div>
  );
}
