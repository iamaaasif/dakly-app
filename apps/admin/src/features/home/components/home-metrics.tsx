import Link from 'next/link';

import type { AdminHomeResponse } from '@dakly/contracts/admin-home';
import { formatCount, formatMoney } from '@dakly/contracts/money';
import { Badge } from '@dakly/ui/badge';
import { Card } from '@dakly/ui/card';

import { formatMicroUsd } from '@/lib/format-micro-usd';

export function HomeMetrics({ home }: { home: AdminHomeResponse }) {
  return (
    <section className="space-y-3" aria-labelledby="metrics-heading">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 id="metrics-heading" className="text-lg font-semibold">
          Today at a glance
        </h2>
        <time className="text-sm text-text-muted" dateTime={home.day}>
          {home.day} · Asia/Dhaka
        </time>
      </div>
      <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {homeFigures(home)
          .filter((metric) => metric.value !== undefined)
          .map(({ label, value, href }) => (
            <Card key={label} className="space-y-1 p-4">
              <dt className="text-sm text-text-muted">
                {href ? (
                  <Link href={href} className="text-action underline">
                    {label}
                  </Link>
                ) : (
                  label
                )}
              </dt>
              <dd className="text-2xl font-semibold tabular-nums">{value}</dd>
            </Card>
          ))}
        {home.aiSpend ? <AiSpendMetric spend={home.aiSpend} /> : null}
      </dl>
    </section>
  );
}

function homeFigures(home: AdminHomeResponse) {
  const revenue = home.mrrPoisha;
  const formattedRevenue = typeof revenue === 'number' ? formatMoney(revenue) : revenue;
  return [
    { label: 'New sign-ups', value: formatCount(home.signUps) },
    {
      label: 'New paying shops',
      value: home.newPayingShops === undefined ? undefined : formatCount(home.newPayingShops),
    },
    {
      label: 'Monthly recurring revenue',
      value: formattedRevenue === null ? 'Unavailable' : formattedRevenue,
    },
    {
      label: 'Failed renewals',
      value: home.failedRenewals === undefined ? undefined : formatCount(home.failedRenewals),
    },
    {
      label: 'Open reconciliation items',
      value:
        home.openReconciliationItems === undefined
          ? undefined
          : formatCount(home.openReconciliationItems),
      href: '/reconciliation',
    },
    {
      label: 'Open abuse reports',
      value: home.openAbuseReports === undefined ? undefined : formatCount(home.openAbuseReports),
      href: '/abuse-reports',
    },
  ];
}

function AiSpendMetric({ spend }: { spend: NonNullable<AdminHomeResponse['aiSpend']> }) {
  return (
    <Card className="space-y-1 p-4">
      <dt className="text-sm text-text-muted">AI spend</dt>
      <dd className="text-2xl font-semibold tabular-nums">{formatMicroUsd(spend.totalMicroUsd)}</dd>
      <dd className="text-sm text-text-muted">
        {spend.budgetMicroUsd === null
          ? 'Daily budget not set'
          : `Daily budget ${formatMicroUsd(spend.budgetMicroUsd)}`}
      </dd>
      {spend.budgetMicroUsd !== null && spend.totalMicroUsd >= spend.budgetMicroUsd ? (
        <dd>
          <Badge variant="warning">Budget reached</Badge>
        </dd>
      ) : null}
    </Card>
  );
}
