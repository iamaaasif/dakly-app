import Link from 'next/link';

import { formatCount } from '@dakly/contracts/money';

import type { CreditPool } from '../billing-data';
import { UsageBar } from './usage-meters';
import { formatLongDate } from '@/lib/format-date';

export function CreditPoolSummary({
  pool,
  overview = false,
}: {
  pool: CreditPool;
  overview?: boolean;
}) {
  return (
    <div className="space-y-3">
      <div className="flex items-start justify-between gap-3">
        <h2 className="text-base font-semibold">AI credits left</h2>
        {overview && (
          <Link href="/billing/usage" className="text-sm font-medium underline">
            See usage
          </Link>
        )}
      </div>
      <p className="text-3xl leading-none font-bold tabular-nums">{formatCount(pool.total)}</p>
      <p className="text-sm text-text-muted">
        {formatCount(pool.fromPlan)} from your plan · {formatCount(pool.purchased)} purchased · Plan
        resets {formatLongDate(pool.planResetsAt)}
      </p>
      <UsageBar
        value={Math.max(0, pool.planAllowance - pool.fromPlan)}
        max={pool.planAllowance}
        label="Plan credits used"
        className="bg-primary"
      />
    </div>
  );
}
