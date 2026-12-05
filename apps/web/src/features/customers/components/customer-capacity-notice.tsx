'use client';

import Link from 'next/link';

import { formatCount } from '@dakly/contracts/money';
import { buttonVariants } from '@dakly/ui/button';

import { usePlanOverview } from '@/features/billing/api/plan-overview';
import { useSessionContext } from '@/lib/session-context';

export function CustomerCapacityNotice() {
  const { data } = useSessionContext();
  return data?.currentStore?.canViewBilling ? <CustomerPlanUsage /> : null;
}

function CustomerPlanUsage() {
  const { data } = usePlanOverview();
  const capacity = data?.usage.find(({ key }) => key === 'customers');
  if (!capacity || capacity.isUnlimited || capacity.allowance <= 0) return null;
  const { used, allowance } = capacity;
  if (used < allowance * 0.8) return null;

  return (
    <section
      aria-label="Customer plan usage"
      className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-warning-soft p-4 text-text"
    >
      <div>
        <h2 className="text-sm font-semibold">Customer and lead records</h2>
        <p className="text-sm">
          {formatCount(used)} saved · {formatCount(allowance)} included in your plan
        </p>
      </div>
      <Link href="/billing/usage" className={buttonVariants({ variant: 'secondary' })}>
        View plan usage
      </Link>
    </section>
  );
}
