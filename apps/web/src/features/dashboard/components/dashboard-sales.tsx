import { TrendingUp } from 'lucide-react';
import { useState } from 'react';

import type { DashboardResponse } from '@dakly/contracts/dashboard';
import { cn } from '@dakly/ui/cn';
import { EmptyState } from '@dakly/ui/empty-state';

import { useDashboard } from '../api/dashboard';
import { BanglaLine } from '@/components/bangla-line';
import { formatMonthDay, shiftDayKey, shopDayKey } from '@/lib/format-date';
import { formatWholeTaka } from '@/lib/format-money';

type SalesDays = 7 | 14;
const choices: SalesDays[] = [7, 14];

export function DashboardSales({
  data,
  initialDays,
}: {
  data: DashboardResponse;
  initialDays: SalesDays;
}) {
  const [days, setDays] = useState(initialDays);
  const longerReport = useDashboard(30, initialDays === 7);
  const source = longerReport.data ?? data;
  const sales = source.cards.sales;
  if (!sales) return null;

  const today = shopDayKey(source.asOf, source.timeZone);
  const entries = sales.pointsPoisha.slice(-days).map((value, index, points) => ({
    day: shiftDayKey(today, index - points.length + 1),
    amount: BigInt(value),
  }));
  const total = entries.reduce((sum, item) => sum + item.amount, 0n);

  return (
    <section
      aria-labelledby="dashboard-sales"
      className="min-w-0 rounded-lg border border-border bg-surface p-4 sm:p-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="dashboard-sales" className="font-semibold">
            Sales
          </h2>
          <p className="mt-1 text-xl font-bold tracking-tight tabular-nums">
            {formatWholeTaka(total)}
          </p>
          {entries.length > 0 && (
            <p className="text-sm text-text-muted">
              {formatMonthDay(entries[0]!.day)} – {formatMonthDay(today)}
            </p>
          )}
        </div>
        <SalesPeriod days={days} available={sales.pointsPoisha.length} onChange={setDays} />
      </div>
      <SalesBars entries={entries} />
    </section>
  );
}

function SalesPeriod({
  days,
  available,
  onChange,
}: {
  days: SalesDays;
  available: number;
  onChange: (days: SalesDays) => void;
}) {
  return (
    <div
      aria-label="Sales period"
      role="group"
      className="flex gap-1 rounded-md bg-surface-muted p-1"
    >
      {choices.map((choice) => (
        <button
          key={choice}
          type="button"
          aria-pressed={days === choice}
          disabled={choice > available}
          onClick={() => onChange(choice)}
          className={cn(
            'min-h-10 rounded-md px-3 text-sm font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus',
            days === choice
              ? 'shadow-sm bg-surface text-action-hover'
              : 'text-text-muted hover:text-text',
          )}
        >
          {choice} days
        </button>
      ))}
    </div>
  );
}

function SalesBars({ entries }: { entries: { day: string; amount: bigint }[] }) {
  const max = entries.reduce((high, item) => (item.amount > high ? item.amount : high), 0n);
  return max > 0n ? (
    <ol
      aria-label="Daily sales"
      className="mt-5 flex h-44 items-end gap-1.5 border-b border-border-strong sm:gap-2"
    >
      {entries.map(({ day, amount }, index) => (
        <li
          key={day}
          className="flex h-full min-w-0 flex-1 items-end"
          title={`${formatMonthDay(day)}: ${formatWholeTaka(amount)}`}
        >
          <span className="sr-only">
            {formatMonthDay(day)}: {formatWholeTaka(amount)}
          </span>
          <span
            aria-hidden="true"
            className={cn(
              'block min-h-px w-full rounded-t-sm',
              index === entries.length - 1 ? 'bg-action' : 'bg-blue-200',
            )}
            style={{ height: `${Number((amount * 100n) / max)}%` }}
          />
        </li>
      ))}
    </ol>
  ) : (
    <EmptyState
      icon={TrendingUp}
      title="No sales in this period"
      description={
        <>
          Sales from orders placed during these dates will appear here.
          <BanglaLine>এই সময়ের অর্ডার থেকে বিক্রি এখানে দেখা যাবে।</BanglaLine>
        </>
      }
      className="mt-5 min-h-44 rounded-md bg-surface-muted py-8"
    />
  );
}
