import type { CustomerInsightKpis } from '@dakly/contracts/customer-insights';
import { formatCount, formatMoney } from '@dakly/contracts/money';
import { Card } from '@dakly/ui/card';

import { formatPercent } from '@/lib/format-percent';

function valueOf(value: number | null, format: (value: number) => string) {
  return value === null ? 'Not enough orders yet' : format(value);
}

export function InsightKpiCards({ kpis, orders }: { kpis: CustomerInsightKpis; orders: number }) {
  const items = [
    {
      title: 'Buy again',
      value: valueOf(kpis.repeatPurchasePercent, (value) => formatPercent(value / 100)),
    },
    {
      title: 'Usual gap',
      value: valueOf(kpis.usualGapDays, (value) => `${formatCount(value)} days`),
    },
    { title: 'Average spend per customer', value: valueOf(kpis.averageSpendPoisha, formatMoney) },
    { title: 'Orders', value: formatCount(orders) },
  ];
  return (
    <dl aria-label="Customer insight metrics" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      {items.map(({ title, value }) => (
        <Card key={title} className="space-y-1 p-3 sm:p-4">
          <dt className="text-sm text-text-muted">{title}</dt>
          <dd className="text-md font-semibold tabular-nums">{value}</dd>
        </Card>
      ))}
    </dl>
  );
}
