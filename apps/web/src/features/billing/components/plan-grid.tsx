import { Check } from 'lucide-react';
import { useState, type ReactNode } from 'react';

import { formatCount, formatMoney } from '@dakly/contracts/money';
import { Badge } from '@dakly/ui/badge';
import { Button } from '@dakly/ui/button';
import { Card } from '@dakly/ui/card';
import { cn } from '@dakly/ui/cn';

import { useSubscriptionAction } from '../api/subscription-actions';
import {
  type BillingCycle,
  type BillingPlan,
  type BillingOverview,
  cycleLabels,
  useCanChangeBilling,
} from '../billing-data';
import { billingPrimaryAction } from './billing-layout';
import { usageLabels } from './usage-meters';
import { formatLongDate } from '@/lib/format-date';

type PlanGridProps = { plans: BillingPlan[]; overview: BillingOverview };

const descriptions: Record<string, string> = {
  starter: 'For new shops building a repeat customer base.',
  growth: 'For growing shops running regular campaigns.',
  pro: 'For established shops with bigger teams.',
};

export function PlanGrid({ plans, overview }: PlanGridProps) {
  const { planCode: currentCode, billingCycle: currentCycle } = overview;
  const change = useSubscriptionAction({ path: '/billing/plan-change' });
  const canEdit = useCanChangeBilling(overview.status);
  const currentPlan = plans.find((plan) => plan.code === currentCode);
  const [cycle, setCycle] = useState<BillingCycle>(currentCycle);
  const supportsQuarterly = plans.some((plan) => plan.quarterlyPricePoisha !== undefined);
  const ordered = [...plans].sort(
    (a, b) => Number(!a.monthlyPricePoisha) - Number(!b.monthlyPricePoisha),
  );
  const canSwitch = canEdit && !change.isPending && (supportsQuarterly || cycle === currentCycle);
  const submitChange = (planCode: string, billingCycle: BillingCycle) =>
    change.mutate(supportsQuarterly ? { planCode, billingCycle } : { planCode });
  return (
    <section id="plans" className="space-y-4" aria-label="Available plans">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <PriceNote vatRateBasisPoints={overview.vatRateBasisPoints} />
        <CycleSwitch cycle={cycle} supportsQuarterly={supportsQuarterly} onChange={setCycle} />
      </div>
      <p className="text-sm text-text-muted">Changes take effect at your next renewal.</p>
      <PendingPlan plans={plans} overview={overview} change={change.data}>
        {canEdit && (
          <Button
            variant="secondary"
            size="sm"
            loading={change.isPending}
            onClick={() => submitChange(currentCode, currentCycle)}
          >
            Keep current plan
          </Button>
        )}
      </PendingPlan>
      {change.error && (
        <p role="alert" className="text-sm text-danger">
          {change.error.message}
        </p>
      )}
      {plans.length === 0 && <p className="text-sm text-text-muted">No plans are available.</p>}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {ordered.map((plan) => (
          <PlanCard
            key={plan.code}
            {...{ plan, cycle }}
            current={plan.code === currentCode && cycle === currentCycle}
            samePlan={plan.code === currentCode}
            currentMonthlyPoisha={currentPlan?.monthlyPricePoisha ?? 0}
            disabled={!canSwitch}
            onSwitch={() => submitChange(plan.code, cycle)}
          />
        ))}
      </div>
    </section>
  );
}

const savings = { monthly: null, quarterly: 'Save 10%', yearly: 'Save 20%' };

function CycleSwitch({
  cycle,
  onChange,
  supportsQuarterly,
}: {
  cycle: BillingCycle;
  onChange: (cycle: BillingCycle) => void;
  supportsQuarterly: boolean;
}) {
  return (
    <div
      role="group"
      aria-label="Billing cycle"
      className="flex w-full flex-wrap rounded-lg bg-surface-muted p-1 sm:w-auto"
    >
      {(['monthly', 'quarterly', 'yearly'] as const).map((value) => (
        <Button
          key={value}
          size="sm"
          variant="secondary"
          aria-pressed={cycle === value}
          disabled={value === 'quarterly' && !supportsQuarterly}
          onClick={() => onChange(value)}
          className={cn(
            'flex-1 border-transparent',
            cycle !== value && 'bg-transparent text-text-muted',
          )}
        >
          {cycleLabels[value]}
          {supportsQuarterly && savings[value] && (
            <Badge variant={value === 'quarterly' ? 'warning' : 'info'}>{savings[value]}</Badge>
          )}
        </Button>
      ))}
    </div>
  );
}

type PlanCardProps = {
  plan: BillingPlan;
  cycle: BillingCycle;
  current: boolean;
  samePlan: boolean;
  currentMonthlyPoisha: number;
  disabled: boolean;
  onSwitch: () => void;
};

function PlanCard({
  plan,
  cycle,
  current,
  currentMonthlyPoisha,
  samePlan,
  disabled,
  onSwitch,
}: PlanCardProps) {
  const price = {
    monthly: plan.monthlyPricePoisha,
    quarterly: plan.quarterlyPricePoisha,
    yearly: plan.yearlyPricePoisha,
  }[cycle];
  const interval = { monthly: 'month', quarterly: 'quarter', yearly: 'year' }[cycle];
  const upgrade = plan.monthlyPricePoisha > currentMonthlyPoisha;
  const action = planAction(plan.name, cycle, { samePlan, upgrade });
  const limits = Object.entries(usageLabels).filter(([key]) => (plan.limits[key] ?? 0) > 0);
  return (
    <Card
      className={cn('space-y-4 p-5 shadow-none', current && 'border-inverse ring-1 ring-inverse')}
    >
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-semibold">{plan.name}</h3>
        {current && <Badge variant="neutral">Current</Badge>}
      </div>
      <PlanPrice price={price} interval={interval} />
      {descriptions[plan.code] && (
        <p className="min-h-10 text-sm text-text-muted">{descriptions[plan.code]}</p>
      )}
      <Button
        variant="secondary"
        size="sm"
        className={cn('w-full', upgrade && !current && billingPrimaryAction)}
        disabled={disabled || current || price === undefined}
        onClick={onSwitch}
      >
        {current ? 'Current plan' : action}
      </Button>
      <ul className="space-y-2 border-t border-border pt-4 text-sm">
        {limits.map(([key, label]) => (
          <li key={key} className="flex items-center gap-2">
            <Check size={16} aria-hidden="true" className="shrink-0 text-success" />
            {formatCount(plan.limits[key] ?? 0)} {label.toLowerCase()}
          </li>
        ))}
      </ul>
    </Card>
  );
}

function PendingPlan({
  plans,
  overview,
  change,
  children,
}: {
  plans: BillingPlan[];
  overview: BillingOverview;
  change: ReturnType<typeof useSubscriptionAction>['data'];
  children: ReactNode;
}) {
  const name = pendingPlanName(plans, overview, change);
  const cycle = change ? change.pendingBillingCycle : overview.pendingBillingCycle;
  const { effectiveAt = overview.periodEnd, nextBillPoisha = overview.nextBillPoisha } =
    change ?? {};
  if (!(name ?? cycle)) return null;
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <p role="status" className="text-sm font-medium">
        {name ?? overview.planName} · {cycleLabels[cycle ?? overview.billingCycle]} · Effective{' '}
        {formatLongDate(effectiveAt)} · Next bill {formatMoney(nextBillPoisha)}
      </p>
      {children}
    </div>
  );
}

function planAction(
  planName: string,
  cycle: BillingCycle,
  { samePlan, upgrade }: { samePlan: boolean; upgrade: boolean },
) {
  if (samePlan) return `Switch to ${cycleLabels[cycle].toLowerCase()}`;
  return `${upgrade ? 'Upgrade' : 'Downgrade'} to ${planName}`;
}

function PlanPrice({ price, interval }: { price?: number; interval: string }) {
  return (
    <p>
      <span className="text-2xl font-bold tabular-nums">
        {price === undefined ? 'Unavailable' : formatMoney(price)}
      </span>
      <span className="text-sm text-text-muted">
        {' '}
        {price === 0 ? 'forever' : price !== undefined && `/ ${interval}`}
      </span>
    </p>
  );
}

function PriceNote({ vatRateBasisPoints }: { vatRateBasisPoints: number }) {
  return (
    <p className="text-sm text-text-muted">
      Prices in Taka. {vatRateBasisPoints > 0 && `Plus ${vatRateBasisPoints / 100}% VAT.`}
    </p>
  );
}

function pendingPlanName(
  plans: BillingPlan[],
  overview: BillingOverview,
  change: ReturnType<typeof useSubscriptionAction>['data'],
) {
  if (!change) return overview.pendingPlanName;
  return plans.find(({ code }) => code === change.pendingPlanCode)?.name;
}
