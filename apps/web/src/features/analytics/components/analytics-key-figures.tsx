import { ChartLine, Send, ShoppingBag, Tag, Target, type LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';

import type { AnalyticsOverviewResponse, AnalyticsView } from '@dakly/contracts/analytics';
import { formatCount } from '@dakly/contracts/money';
import { Button } from '@dakly/ui/button';
import { Card } from '@dakly/ui/card';
import { cn } from '@dakly/ui/cn';

import { AnalyticsChange } from './analytics-change';
import { formatWholeTaka } from '@/lib/format-money';

// Fewer than 20 people is too few to say a figure moved (feature doc, states and edge cases).
const TOO_FEW_PEOPLE = 20n;

type FigureProps = {
  title: string;
  icon: LucideIcon;
  tone: string;
  value: string;
  change?: ReactNode;
  note: string;
};

export function AnalyticsKeyFigures({
  data,
  view,
  windowDays,
  onOpenCounting,
}: {
  data: AnalyticsOverviewResponse;
  view: AnalyticsView;
  windowDays: number | undefined;
  onOpenCounting: () => void;
}) {
  return (
    <section
      aria-label="Key figures"
      className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6 xl:grid-cols-5"
    >
      {figuresFor(data, view.compare, windowDays).map(
        ({ title, icon: Icon, tone, value, change, note }) => (
          // Five cards fill a 6-column row as 3 over 2, so no empty cell is left beside the last card.
          <Card
            key={title}
            className="flex min-w-0 flex-col gap-2.5 p-4 sm:last:col-span-2 lg:col-span-2 xl:[&:nth-child(n)]:col-span-1 lg:[&:nth-child(n+4)]:col-span-3 xl:[&:nth-child(n+4)]:col-span-1"
          >
            <h2 className="flex items-center gap-2 text-sm font-semibold">
              <span className={cn('shrink-0 rounded-md p-2', tone)}>
                <Icon aria-hidden="true" className="size-4" strokeWidth={1.75} />
              </span>
              {title}
            </h2>
            <p className="text-xl font-bold tabular-nums">{value}</p>
            {change}
            <p className="mt-auto text-sm text-text-muted">{note}</p>
            {title === 'Money from marketing' && (
              <Button
                variant="link"
                className="min-h-0 justify-start py-0 text-sm"
                onClick={onOpenCounting}
              >
                How Dakly counts orders
              </Button>
            )}
          </Card>
        ),
      )}
    </section>
  );
}

function figuresFor(
  { marketing, messages }: AnalyticsOverviewResponse,
  compare: boolean,
  windowDays: number | undefined,
) {
  const delta = deltaFor(compare);
  const { revenue, orders } = marketing;
  const people = messages.tappedPeople;
  const figures: FigureProps[] = [
    {
      title: 'Money from marketing',
      icon: ShoppingBag,
      tone: 'bg-primary-soft text-action-hover',
      value: formatWholeTaka(BigInt(revenue.currentPoisha)),
      change: delta(revenue.currentPoisha, revenue.previousPoisha),
      note: moneyNote(windowDays),
    },
    {
      title: 'Orders',
      icon: ChartLine,
      tone: 'bg-ai-soft text-ai',
      value: formatCount(orders.current),
      change: delta(orders.current, orders.previous),
      note: 'Orders Dakly could link to your marketing.',
    },
    {
      title: 'Messages sent',
      icon: Send,
      tone: 'bg-info-soft text-info',
      value: formatCount(messages.sent.current),
      change: delta(messages.sent.current, messages.sent.previous),
      note:
        messages.deliveredPercent === null
          ? 'No messages were sent in this period.'
          : `${messages.deliveredPercent}% reached the customer's phone or inbox.`,
    },
    {
      title: 'Tapped your link',
      icon: Target,
      tone: 'bg-success-soft text-success',
      value: messages.tapPercent === null ? '0%' : `${messages.tapPercent}%`,
      change: delta(people.current, people.previous, { minimum: TOO_FEW_PEOPLE }),
      note: `${formatCount(people.current)} ${people.current === 1 ? 'person' : 'people'} opened your link or button.`,
    },
    {
      title: 'Cost of messages',
      icon: Tag,
      tone: 'bg-surface-muted text-text',
      value: formatWholeTaka(BigInt(messages.cost.currentPoisha)),
      change: delta(messages.cost.currentPoisha, messages.cost.previousPoisha, {
        lowerIsBetter: true,
      }),
      note: 'Messenger messages are free.',
    },
  ];
  return figures;
}

function deltaFor(compare: boolean) {
  return (
    current: number | string,
    previous: number | string,
    options: { minimum?: bigint; lowerIsBetter?: boolean } = {},
  ) =>
    compare && <AnalyticsChange total={BigInt(current)} previous={BigInt(previous)} {...options} />;
}

function moneyNote(windowDays: number | undefined) {
  const posts = 'Tracked social posts use 7 days.';
  if (windowDays === undefined)
    return `Orders appear here when Dakly links them to your marketing. ${posts}`;
  const unit = windowDays === 1 ? 'day' : 'days';
  return `Orders appear here when Dakly links them to your marketing. For campaign and workflow messages, your window is ${windowDays} ${unit}. ${posts}`;
}
