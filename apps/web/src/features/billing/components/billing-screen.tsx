'use client';

import { Plus, Zap } from 'lucide-react';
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
import { useCanChangeBilling, useIsBillingOwner } from '../billing-data';
import { BillingLayout, billingPrimaryAction } from './billing-layout';
import { CancelPlan } from './cancel-plan';
import { CreditTopUp } from './credit-top-up';
import { PaymentHistory } from './payment-history';
import { SubscriptionPayNow } from './subscription-pay-now';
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
  const canEdit = useCanChangeBilling(overview.data?.status);
  return (
    <BillingLayout active="Overview">
      {overview.isError && (
        <QueryError message="Could not load your plan." onRetry={() => void overview.refetch()} />
      )}
      {!overview.isError && !overview.data && <Skeleton className="h-64 w-full" />}
      {overview.data && (
        <>
          <SubscriptionPaymentBanner status={overview.data.status} />
          <PlanSummary overview={overview.data} canEdit={canEdit} />
          <Card className="space-y-4 p-5 shadow-none">
            <Credits overview={overview.data} />
            {canEdit && <CreditTopUp />}
          </Card>
        </>
      )}
      <PaymentHistory />
      {overview.data && canEdit && <CancelPlan overview={overview.data} />}
    </BillingLayout>
  );
}

function SubscriptionPaymentBanner({ status }: { status: PlanOverview['status'] }) {
  const isOwner = useIsBillingOwner();
  if (status !== 'past_due' && status !== 'read_only') return null;
  return (
    <Card className="flex flex-wrap items-center justify-between gap-3 p-5 shadow-none">
      <p className="text-sm font-medium">
        {status === 'read_only'
          ? 'Your shop is read-only until you pay for your plan.'
          : 'Your plan payment is due.'}
      </p>
      {isOwner && <SubscriptionPayNow />}
    </Card>
  );
}

function PlanSummary({ overview, canEdit }: { overview: PlanOverview; canEdit: boolean }) {
  const status = statuses[overview.status];
  const unit = renewalInterval[overview.billingCycle];
  const date = formatLongDate(overview.periodEnd);
  return (
    <Card className="flex flex-wrap items-center justify-between gap-4 p-5 shadow-none">
      <div className="flex min-w-0 items-center gap-3">
        <span className="grid size-11 shrink-0 place-items-center rounded-lg bg-primary-soft text-action">
          <Zap size={19} aria-hidden="true" />
        </span>
        <div className="space-y-1">
          <h2 className="text-base font-semibold">
            {overview.planName} plan{' '}
            <span className="text-sm font-medium text-text-muted">
              · {formatMoney(overview.pricePoisha)} / {unit}
            </span>
          </h2>
          <p className="text-sm text-text-muted">{renewalDescription(overview, date)}</p>
          {overview.status !== 'active' && <Badge variant={status.variant}>{status.label}</Badge>}
          {showNextBill(overview) && (
            <p className="text-xs text-text-muted">
              Next bill {formatMoney(overview.nextBillPoisha)}{' '}
              {overview.vatRateBasisPoints > 0 ? 'including VAT' : ''}
            </p>
          )}
        </div>
      </div>
      <div className="flex flex-wrap gap-2">
        {canEdit && (
          <a
            href="#add-ai-credits"
            className={buttonVariants({ variant: 'secondary', size: 'sm' })}
          >
            <Plus size={16} aria-hidden="true" /> Add AI credits
          </a>
        )}
        <Link
          href="/billing/plans"
          className={cn(buttonVariants({ size: 'sm' }), billingPrimaryAction)}
        >
          {canEdit ? 'Upgrade plan' : 'View plans'}
        </Link>
      </div>
    </Card>
  );
}

function showNextBill(overview: PlanOverview) {
  return (
    overview.nextBillPoisha > 0 &&
    !overview.isCancellationScheduled &&
    !overview.pendingPlanName &&
    !overview.pendingBillingCycle &&
    overview.status !== 'cancelled'
  );
}

const renewalInterval = { monthly: 'month', quarterly: 'quarter', yearly: 'year' };

function renewalDescription(overview: PlanOverview, date: string) {
  if (overview.status === 'cancelled') return `Plan ended ${date}`;
  if (overview.isCancellationScheduled) return `Plan ends ${date}`;
  return `Renews ${date} · One-time payment link`;
}

function Credits({ overview }: { overview: PlanOverview }) {
  const { total, fromPlan, purchased, planAllowance, planResetsAt } = overview.aiCredits;
  return (
    <div className="space-y-3">
      <div className="flex justify-between gap-3">
        <h2 className="text-base font-semibold">AI credits left</h2>
        <Link
          href="/billing/usage"
          className="shrink-0 text-sm font-medium underline underline-offset-2"
        >
          See usage
        </Link>
      </div>
      <p className="text-3xl leading-none font-bold tabular-nums">{formatCount(total)}</p>
      <p className="text-sm text-text-muted">
        {formatCount(fromPlan)} from your plan
        {purchased > 0 && ` · ${formatCount(purchased)} purchased`} · Plan resets{' '}
        {formatLongDate(planResetsAt)}
      </p>
      <UsageBar
        value={planAllowance - fromPlan}
        max={planAllowance}
        label="Plan AI credits used"
        className="bg-primary"
      />
    </div>
  );
}
