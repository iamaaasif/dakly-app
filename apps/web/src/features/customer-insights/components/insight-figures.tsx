import type { InsightFigures } from '@dakly/contracts/customer-insights';
import { formatCount } from '@dakly/contracts/money';

const weekdays = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

function clock(hour: number) {
  return `${hour % 12 === 0 ? 12 : hour % 12} ${hour < 12 ? 'AM' : 'PM'}`;
}

export const insightTitles: Record<InsightFigures['kind'], string> = {
  first_product_regulars: 'First product that creates regulars',
  due_to_reorder: 'Due to reorder',
  best_time: 'Best time to send',
  loyalty_steps: 'Loyalty steps',
  places: 'Places',
};

type Row = { label: string; value: string };

function rowsFor(figures: InsightFigures): Row[] {
  switch (figures.kind) {
    case 'first_product_regulars':
      return figures.categories.map((row) => ({
        label: row.categoryName,
        value: `${row.percentBoughtAgain}% bought again (${formatCount(row.boughtAgain)} of ${formatCount(row.customers)})`,
      }));
    case 'due_to_reorder':
      return [
        { label: 'Due now', value: formatCount(figures.dueNow) },
        ...figures.weeks.map((week, index) => ({
          label: index === 0 ? 'Expected this week' : `Week starting ${week.weekStart}`,
          value: formatCount(week.customers),
        })),
      ];
    case 'best_time':
      return figures.topSlots.map((slot) => ({
        label: `${weekdays[slot.weekday]}, ${clock(slot.hour)}`,
        value: `${formatCount(slot.orders)} orders`,
      }));
    case 'loyalty_steps':
      return [
        { label: 'Customers', value: formatCount(figures.buyers) },
        { label: 'Reached 2nd order', value: formatCount(figures.reachedSecond) },
        { label: 'Reached 3rd order', value: formatCount(figures.reachedThird) },
        { label: 'Reached 5th order', value: formatCount(figures.reachedFifth) },
      ];
    case 'places':
      return figures.districts.map((row) => ({
        label: row.district,
        value: `${formatCount(row.orders)} orders · ${row.percentRepeat}% repeat`,
      }));
  }
}

export function InsightFiguresList({ figures }: { figures: InsightFigures }) {
  const rows = rowsFor(figures);
  if (!rows.length) return <p className="text-sm text-text-muted">Not enough data for this yet.</p>;
  return (
    <dl className="divide-y divide-border text-sm">
      {rows.map((row) => (
        <div key={row.label} className="flex flex-wrap justify-between gap-x-4 gap-y-0.5 py-2">
          <dt className="text-text-secondary">{row.label}</dt>
          <dd className="font-medium">{row.value}</dd>
        </div>
      ))}
    </dl>
  );
}
