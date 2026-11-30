import { Check } from 'lucide-react';
import { useState } from 'react';

import type { PlanOverview, PublicPlan } from '@dakly/contracts/billing';
import { formatCount, formatMoney } from '@dakly/contracts/money';
import { Badge } from '@dakly/ui/badge';
import { Button } from '@dakly/ui/button';
import { Card } from '@dakly/ui/card';
import { cn } from '@dakly/ui/cn';

import { useSubscriptionAction } from '../api/subscription-actions';
import { billingPrimaryAction } from './billing-layout';
import { usageLabels } from './usage-meters';

type Cycle = PlanOverview['billingCycle'];

type PlanGridProps = {
  plans: PublicPlan[];
  currentCode: string;
  currentCycle: Cycle;
  pendingPlanName: string | null;
  vatPercent: number;
};

const descriptions: Record<string, string> = {
  starter: 'For new shops building a repeat customer base.',
  growth: 'For growing shops running regular campaigns.',
  pro: 'For established shops with bigger teams.',
};

export function PlanGrid({
  plans,
  currentCode,
  currentCycle,
  pendingPlanName,
  vatPercent,
}: PlanGridProps) {
  const change = useSubscriptionAction({ path: '/billing/plan-change' });
  const currentPlan = plans.find((plan) => plan.code === currentCode);
  const [cycle, setCycle] = useState<Cycle>(currentCycle);
  const ordered = [
    ...plans.filter((plan) => plan.monthlyPricePoisha > 0),
    ...plans.filter((plan) => plan.monthlyPricePoisha === 0),
  ];
  return (
    <section id="plans" className="space-y-4" aria-label="Available plans">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-text-muted">Prices in Taka, plus {vatPercent}% VAT.</p>
        <CycleSwitch cycle={cycle} onChange={setCycle} />
      </div>
      <p className="text-sm text-text-muted">
        {cycle === currentCycle
          ? 'A plan change takes effect on your next bill.'
          : 'These prices are for comparison. You can change plans on your current billing cycle.'}
      </p>
      {pendingPlanName && (
        <p role="status" className="text-sm font-medium">
          Your next bill will be on {pendingPlanName}.
        </p>
      )}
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
            current={plan.code === currentCode}
            currentMonthlyPoisha={currentPlan?.monthlyPricePoisha ?? 0}
            disabled={cycle !== currentCycle || change.isPending}
            onSwitch={() => change.mutate({ planCode: plan.code })}
          />
        ))}
      </div>
    </section>
  );
}

function CycleSwitch({ cycle, onChange }: { cycle: Cycle; onChange: (cycle: Cycle) => void }) {
  return (
    <div role="group" aria-label="Billing cycle" className="flex rounded-lg bg-surface-muted p-1">
      {(['monthly', 'yearly'] as const).map((value) => (
        <Button
          key={value}
          size="sm"
          variant="secondary"
          aria-pressed={cycle === value}
          onClick={() => onChange(value)}
          className={cn(
            'border-transparent px-4',
            cycle !== value && 'bg-transparent text-text-muted',
          )}
        >
          {value === 'monthly' ? 'Monthly' : 'Yearly'}
        </Button>
      ))}
    </div>
  );
}

type PlanCardProps = {
  plan: PublicPlan;
  cycle: Cycle;
  current: boolean;
  currentMonthlyPoisha: number;
  disabled: boolean;
  onSwitch: () => void;
};

function PlanCard({
  plan,
  cycle,
  current,
  currentMonthlyPoisha,
  disabled,
  onSwitch,
}: PlanCardProps) {
  const price = cycle === 'monthly' ? plan.monthlyPricePoisha : plan.yearlyPricePoisha;
  const upgrade = plan.monthlyPricePoisha > currentMonthlyPoisha;
  const limits = Object.entries(usageLabels).filter(([key]) => (plan.limits[key] ?? 0) > 0);
  return (
    <Card
      className={cn('space-y-4 p-5 shadow-none', current && 'border-inverse ring-1 ring-inverse')}
    >
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-semibold">{plan.name}</h3>
        {current && <Badge variant="neutral">Current</Badge>}
      </div>
      <p>
        <span className="text-2xl font-bold tabular-nums">{formatMoney(price)}</span>
        <span className="text-sm text-text-muted">
          {' '}
          {price === 0 ? 'forever' : `/ ${cycle === 'monthly' ? 'month' : 'year'}`}
        </span>
      </p>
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
        {current ? 'Current plan' : `${upgrade ? 'Upgrade' : 'Downgrade'} to ${plan.name}`}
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
