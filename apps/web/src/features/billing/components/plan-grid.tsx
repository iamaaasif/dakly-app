import { Check } from 'lucide-react';
import { useState, type ReactNode } from 'react';

import {
  billingCycles,
  type PlanChangeResult,
  type PlanOverview,
  type PublicPlan,
} from '@dakly/contracts/billing';
import { formatCount, formatMoney } from '@dakly/contracts/money';
import { cycleDiscountPercent, type PricingCycle } from '@dakly/contracts/plan-pricing';
import { Badge } from '@dakly/ui/badge';
import { Button } from '@dakly/ui/button';
import { Card } from '@dakly/ui/card';
import { cn } from '@dakly/ui/cn';

import { useSubscriptionAction } from '../api/subscription-actions';
import { cycleLabels, planPriceForCycle, useCanChangeBilling } from '../billing-data';
import { billingPrimaryAction } from './billing-layout';
import { PlanDowngradeDialog } from './plan-downgrade-dialog';
import { PlanUpgradeDialog } from './plan-upgrade-dialog';
import { usageLabels } from './usage-meters';
import { formatLongDate } from '@/lib/format-date';

type PlanGridProps = { plans: PublicPlan[]; overview: PlanOverview };
type PlanConfirmation = { plan: PublicPlan; kind: 'upgrade' | 'downgrade'; cycle: PricingCycle };

const descriptions: Record<string, string> = {
  starter: 'For new shops building a repeat customer base.',
  growth: 'For growing shops running regular campaigns.',
  pro: 'For established shops with bigger teams.',
};

export function PlanGrid({ plans, overview }: PlanGridProps) {
  const { planCode: currentCode, billingCycle: currentCycle } = overview;
  const change = useSubscriptionAction({ path: '/billing/plan-change' });
  const canEdit = useCanChangeBilling(overview.status);
  const [confirmation, setConfirmation] = useState<PlanConfirmation>();
  const [cycle, setCycle] = useState<PricingCycle>(currentCycle);
  const closeConfirmation = () => setConfirmation(undefined);
  const submitChange = (planCode: string, billingCycle: PricingCycle, onSuccess?: () => void) =>
    change.mutate({ planCode, billingCycle }, { onSuccess });
  function selectPlan(plan: PublicPlan, kind: PlanConfirmation['kind'] | 'change') {
    if (kind === 'change') submitChange(plan.code, cycle);
    else {
      change.reset();
      setConfirmation({ plan, kind, cycle });
    }
  }
  return (
    <section id="plans" className="space-y-4" aria-label="Available plans">
      <PlanGridHeader
        vatRateBasisPoints={overview.vatRateBasisPoints}
        cycle={cycle}
        onCycle={setCycle}
      />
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
      {change.error && confirmation?.kind !== 'downgrade' && (
        <p role="alert" className="text-sm text-danger">
          {change.error.message}
        </p>
      )}
      {plans.length === 0 && <p className="text-sm text-text-muted">No plans are available.</p>}
      <AvailablePlans
        plans={plans}
        overview={overview}
        cycle={cycle}
        disabled={!canEdit || change.isPending}
        onSwitch={selectPlan}
      />
      <PlanChangeDialog
        {...{ confirmation, overview }}
        pending={change.isPending}
        error={change.error?.message}
        onClose={closeConfirmation}
        onDowngrade={(planCode, billingCycle) =>
          submitChange(planCode, billingCycle, closeConfirmation)
        }
      />
    </section>
  );
}

function PlanGridHeader({
  vatRateBasisPoints,
  cycle,
  onCycle,
}: {
  vatRateBasisPoints: number;
  cycle: PricingCycle;
  onCycle: (cycle: PricingCycle) => void;
}) {
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <PriceNote vatRateBasisPoints={vatRateBasisPoints} />
        <CycleSwitch cycle={cycle} onChange={onCycle} />
      </div>
      <p className="text-sm text-text-muted">
        Same-cycle upgrades start after payment. Other changes start at your next renewal.
      </p>
    </>
  );
}

type PlanChangeDialogProps = {
  confirmation?: PlanConfirmation;
  overview: PlanOverview;
  pending: boolean;
  error?: string;
  onClose: () => void;
  onDowngrade: (planCode: string, cycle: PricingCycle) => void;
};

function PlanChangeDialog({ confirmation, onDowngrade, ...dialog }: PlanChangeDialogProps) {
  if (!confirmation) return null;
  const { plan, kind, cycle } = confirmation;
  if (kind === 'upgrade')
    return <PlanUpgradeDialog plan={plan} overview={dialog.overview} onClose={dialog.onClose} />;
  return (
    <PlanDowngradeDialog
      plan={plan}
      cycle={cycle}
      {...dialog}
      onConfirm={() => onDowngrade(plan.code, cycle)}
    />
  );
}

function AvailablePlans({
  plans,
  overview,
  cycle,
  disabled,
  onSwitch,
}: PlanGridProps & {
  cycle: PricingCycle;
  disabled: boolean;
  onSwitch: (plan: PublicPlan, kind: PlanConfirmation['kind'] | 'change') => void;
}) {
  const { planCode, billingCycle, status, isCancellationScheduled } = overview;
  const currentMonthlyPoisha =
    overview.catalogueMonthlyPricePoisha ??
    plans.find((plan) => plan.code === planCode)?.monthlyPricePoisha;
  const immediateUpgrade =
    status === 'active' && !isCancellationScheduled && cycle === billingCycle;
  const ordered = [...plans].sort(
    (a, b) => Number(!a.monthlyPricePoisha) - Number(!b.monthlyPricePoisha),
  );
  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {ordered.map((plan) => (
        <PlanCard
          key={plan.code}
          {...{ plan, cycle, disabled }}
          current={plan.code === planCode && cycle === billingCycle}
          samePlan={plan.code === planCode}
          currentMonthlyPoisha={currentMonthlyPoisha ?? 0}
          onSwitch={() => onSwitch(plan, changeKind(plan, currentMonthlyPoisha, immediateUpgrade))}
        />
      ))}
    </div>
  );
}

function changeKind(plan: PublicPlan, currentPrice: number | undefined, immediate: boolean) {
  if (currentPrice === undefined) return 'change';
  if (plan.monthlyPricePoisha < currentPrice) return 'downgrade';
  if (immediate && plan.monthlyPricePoisha > currentPrice) return 'upgrade';
  return 'change';
}

function CycleSwitch({
  cycle,
  onChange,
}: {
  cycle: PricingCycle;
  onChange: (cycle: PricingCycle) => void;
}) {
  return (
    <div
      role="group"
      aria-label="Billing cycle"
      className="flex w-full flex-wrap rounded-lg bg-surface-muted p-1 sm:w-auto"
    >
      {billingCycles.map((value) => (
        <Button
          key={value}
          size="sm"
          variant="secondary"
          aria-pressed={cycle === value}
          onClick={() => onChange(value)}
          className={cn(
            'flex-1 border-transparent',
            cycle !== value && 'bg-transparent text-text-muted',
          )}
        >
          {cycleLabels[value]}
          {cycleDiscountPercent[value] > 0 && (
            <Badge variant={value === 'quarterly' ? 'warning' : 'info'}>
              {`Save ${cycleDiscountPercent[value]}%`}
            </Badge>
          )}
        </Button>
      ))}
    </div>
  );
}

type PlanCardProps = {
  plan: PublicPlan;
  cycle: PricingCycle;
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
  const price = planPriceForCycle(plan, cycle);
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
        disabled={disabled || current}
        onClick={onSwitch}
      >
        {current ? 'Current plan' : action}
      </Button>
      <ul className="space-y-2 border-t border-border pt-4 text-sm">
        {limits.map(([key, label]) => (
          <li key={key} className="flex items-center gap-2">
            <Check size={16} aria-hidden="true" className="shrink-0 text-success" />
            {formatCount(plan.limits[key] ?? 0)}{' '}
            {key === 'ai_credits' ? 'AI credits per billing period' : label.toLowerCase()}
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
  plans: PublicPlan[];
  overview: PlanOverview;
  change: PlanChangeResult | undefined;
  children: ReactNode;
}) {
  const name = pendingPlanName(plans, overview, change);
  const cycle = change ? change.pendingBillingCycle : overview.pendingBillingCycle;
  const { effectiveAt = overview.periodEnd, nextBillPoisha } = change ?? {};
  if (!(name ?? cycle)) return null;
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <p role="status" className="text-sm font-medium">
        {name ?? overview.planName} · {cycleLabels[cycle ?? overview.billingCycle]} · Effective{' '}
        {formatLongDate(effectiveAt)}
        {nextBillPoisha !== undefined && ` · Next bill ${formatMoney(nextBillPoisha)}`}
      </p>
      {children}
    </div>
  );
}

function planAction(
  planName: string,
  cycle: PricingCycle,
  { samePlan, upgrade }: { samePlan: boolean; upgrade: boolean },
) {
  if (samePlan) return `Switch to ${cycleLabels[cycle].toLowerCase()}`;
  return `${upgrade ? 'Upgrade' : 'Downgrade'} to ${planName}`;
}

function PlanPrice({ price, interval }: { price: number; interval: string }) {
  return (
    <p>
      <span className="text-2xl font-bold tabular-nums">{formatMoney(price)}</span>
      <span className="text-sm text-text-muted"> {price === 0 ? 'forever' : `/ ${interval}`}</span>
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
  plans: PublicPlan[],
  overview: PlanOverview,
  change: PlanChangeResult | undefined,
) {
  if (!change) return overview.pendingPlanName;
  return plans.find(({ code }) => code === change.pendingPlanCode)?.name;
}
