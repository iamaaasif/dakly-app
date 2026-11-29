import { useState } from 'react';

import type { PublicPlan } from '@dakly/contracts/billing';
import { formatCount, formatMoney } from '@dakly/contracts/money';
import { Badge } from '@dakly/ui/badge';
import { Card } from '@dakly/ui/card';
import { cn } from '@dakly/ui/cn';

type Cycle = 'monthly' | 'yearly';

export function PlanGrid({
  plans,
  currentCode,
  vatPercent,
}: {
  plans: PublicPlan[];
  currentCode: string;
  vatPercent: number;
}) {
  const [cycle, setCycle] = useState<Cycle>('monthly');
  return (
    <Card className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h2 className="text-lg font-semibold">Plans</h2>
          <p className="max-w-xl text-sm text-text-muted">
            Prices in Taka, plus {vatPercent}% VAT.
          </p>
        </div>
        <div
          role="group"
          aria-label="Billing cycle"
          className="flex rounded-md bg-surface-muted p-1"
        >
          {(['monthly', 'yearly'] as const).map((value) => (
            <button
              key={value}
              type="button"
              aria-pressed={cycle === value}
              onClick={() => setCycle(value)}
              className={cn(
                'rounded-sm px-3 py-1.5 text-sm font-medium',
                cycle === value ? 'bg-surface shadow-card' : 'text-text-muted',
              )}
            >
              {value === 'monthly' ? 'Monthly' : 'Yearly'}
            </button>
          ))}
        </div>
      </div>
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        {plans.map((plan) => (
          <PlanCard key={plan.code} plan={plan} cycle={cycle} current={plan.code === currentCode} />
        ))}
      </div>
    </Card>
  );
}

function PlanCard({ plan, cycle, current }: { plan: PublicPlan; cycle: Cycle; current: boolean }) {
  const price = cycle === 'monthly' ? plan.monthlyPricePoisha : plan.yearlyPricePoisha;
  const { customers, seats } = plan.limits;
  return (
    <div
      className={cn(
        'space-y-3 rounded-lg border p-4',
        current ? 'border-2 border-success' : 'border-border',
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-semibold">{plan.name}</h3>
        {current ? <Badge variant="success">Current plan</Badge> : null}
      </div>
      <p>
        <span className="text-2xl font-bold">{formatMoney(price)}</span>
        <span className="text-sm text-text-muted">
          {price === 0 ? ' forever' : ` / ${cycle === 'monthly' ? 'month' : 'year'} + VAT`}
        </span>
      </p>
      <ul className="space-y-1 text-sm text-text-muted">
        {customers ? <li>{formatCount(customers)} customers</li> : null}
        {seats ? <li>{formatCount(seats)} team members</li> : null}
      </ul>
    </div>
  );
}
