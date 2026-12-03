import {
  ChevronRight,
  MessageSquare,
  ShoppingBag,
  TrendingUp,
  Truck,
  Users,
  Wallet,
  type LucideIcon,
} from 'lucide-react';
import Link from 'next/link';

import type { DashboardResponse } from '@dakly/contracts/dashboard';
import type { DueSummaryResponse } from '@dakly/contracts/due-book';
import { formatCount } from '@dakly/contracts/money';
import type { SessionContext } from '@dakly/contracts/sessions';
import { cn } from '@dakly/ui/cn';

import { formatWholeTaka } from '@/lib/format-money';

export type DashboardActivity = {
  chatsWaiting?: number;
  ordersToConfirm?: number;
  ordersToPack?: number;
  due?: DueSummaryResponse;
};

type OverviewProps = {
  data?: DashboardResponse;
  period: number;
  activity: DashboardActivity;
  store: NonNullable<SessionContext['currentStore']>;
};

type Tile = {
  label: string;
  value: string;
  detail: string;
  icon: LucideIcon;
  tone: string;
  href?: string;
};

function overviewTiles({ data, period, activity, store }: OverviewProps): Tile[] {
  const { sales, orders, newCustomers } = data?.cards ?? {};
  return [
    store.canViewChats && {
      label: 'Chats waiting for you',
      value: count(activity.chatsWaiting),
      detail: 'Chats that need your team',
      href: '/chats',
      icon: MessageSquare,
      tone: 'bg-danger-soft text-danger',
    },
    store.canViewOrders && {
      label: 'New orders today',
      value: count(orders?.points.at(-1)),
      detail: 'Placed today',
      icon: ShoppingBag,
      tone: 'bg-warning-soft text-warning',
    },
    sales && {
      label: `Sales in ${period} days`,
      value: formatWholeTaka(BigInt(sales.totalPoisha)),
      detail: 'Total sales',
      href: store.canViewAnalytics ? '/analytics' : undefined,
      icon: TrendingUp,
      tone: 'bg-success-soft text-success',
    },
    store.canViewOrders && {
      label: 'Orders to pack',
      value: count(activity.ordersToPack),
      detail: 'Confirmed and ready to pack',
      href: '/orders?stage=to_pack',
      icon: Truck,
      tone: 'bg-primary-soft text-action',
    },
    dueTile(store, activity.due),
    newCustomers && {
      label: 'New customers today',
      value: count(newCustomers.points.at(-1)),
      detail: 'Added today',
      href: '/customers',
      icon: Users,
      tone: 'bg-primary-soft text-action',
    },
  ].filter((tile) => tile !== undefined && tile !== false);
}

function dueTile(store: OverviewProps['store'], due: DueSummaryResponse | undefined) {
  if (!store.canViewDueBook) return undefined;
  return {
    label: 'Due to collect',
    value: due ? formatWholeTaka(BigInt(due.totalOwedPoisha)) : '—',
    detail: due ? `Customers owing: ${count(due.customersOwing)}` : 'Due book balance',
    href: '/due-book',
    icon: Wallet,
    tone: 'bg-warning-soft text-warning',
  };
}

export function DashboardOverview(props: OverviewProps) {
  const tiles = overviewTiles(props);
  if (!tiles.length) return null;
  return (
    <section aria-label="Shop overview" className="space-y-3">
      <h2 className="text-md font-semibold tracking-tight">Today at a glance</h2>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {tiles.map((tile) => (
          <OverviewTile key={tile.label} {...tile} />
        ))}
      </div>
    </section>
  );
}

function count(value: number | string | undefined) {
  return value === undefined ? '—' : formatCount(BigInt(value));
}

function OverviewTile({ label, value, detail, icon: Icon, tone, href }: Tile) {
  const content = (
    <>
      <div className="flex items-center gap-2">
        <span className={cn('grid size-8 shrink-0 place-items-center rounded-md', tone)}>
          <Icon size={16} aria-hidden="true" />
        </span>
        <span className="text-sm font-semibold">{label}</span>
        {href && (
          <ChevronRight aria-hidden="true" size={16} className="ml-auto shrink-0 text-text-muted" />
        )}
      </div>
      <p className="text-xl leading-tight font-bold tracking-tight break-words tabular-nums">
        {value}
      </p>
      <p className="text-xs text-text-muted">{detail}</p>
    </>
  );
  const tile = 'grid min-w-0 gap-2 rounded-lg border border-border bg-surface p-4';
  return href ? (
    <Link
      href={href}
      className={cn(
        tile,
        'hover:border-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus',
      )}
    >
      {content}
    </Link>
  ) : (
    <div className={tile}>{content}</div>
  );
}
