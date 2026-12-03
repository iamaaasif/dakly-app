'use client';

import { Bell } from 'lucide-react';

import type { NotificationCategory, NotificationResponse } from '@dakly/contracts/notifications';
import { Button } from '@dakly/ui/button';
import { cn } from '@dakly/ui/cn';
import { EmptyState } from '@dakly/ui/empty-state';
import { QueryError } from '@dakly/ui/query-error';
import { Skeleton } from '@dakly/ui/skeleton';

import { useNotifications } from '../api/notifications';
import { notificationCategoryLabels, type NotificationView } from '../hooks/use-notification-tab';
import { NotificationCard } from './notification-card';

const groupOrder: NotificationCategory[] = [
  'activity',
  'sell_more',
  'fix_now',
  'billing',
  'security',
];
const groupDots: Record<NotificationCategory, string> = {
  activity: 'bg-success',
  sell_more: 'bg-action',
  fix_now: 'bg-danger',
  billing: 'bg-info',
  security: 'bg-ai',
};

export function NotificationList({
  category,
  view,
}: {
  category?: NotificationCategory;
  view: NotificationView;
}) {
  const notifications = useNotifications(category, view === 'done' ? 'done' : undefined);
  if (notifications.isPending)
    return (
      <div role="status" className="space-y-3">
        <p className="text-sm text-text-muted">Loading notifications…</p>
        <Skeleton className="h-20 w-full" />
        <Skeleton className="h-20 w-full" />
      </div>
    );
  if (notifications.error)
    return (
      <QueryError
        message={notifications.error.message}
        onRetry={() => void notifications.refetch()}
        retryLabel="Retry notifications"
      />
    );

  const items = notifications.data.pages.flatMap((page) =>
    page.items.filter((item) =>
      view === 'done' ? item.status === 'done' : item.status !== 'done',
    ),
  );

  return (
    <div className="space-y-5">
      {!items.length && !notifications.hasNextPage && (
        <EmptyState
          className="rounded-lg border border-border bg-surface"
          icon={Bell}
          title="Nothing here yet"
          description={
            view === 'done'
              ? 'Notifications you mark done show up here.'
              : 'Problems to fix and ideas to sell more show up here.'
          }
        />
      )}
      {(category ? [category] : groupOrder).map((group) => {
        const inGroup = items.filter((item) => item.category === group);
        if (!inGroup.length) return null;
        return <NotificationGroup key={group} group={group} items={inGroup} />;
      })}
      {notifications.hasNextPage ? (
        <Button
          variant="secondary"
          loading={notifications.isFetchingNextPage}
          onClick={() => void notifications.fetchNextPage()}
        >
          Show older notifications
        </Button>
      ) : null}
    </div>
  );
}

type NotificationGroupProps = {
  group: NotificationCategory;
  items: NotificationResponse[];
};

function NotificationGroup({ group, items }: NotificationGroupProps) {
  return (
    <section aria-label={notificationCategoryLabels[group]} className="space-y-2">
      <h3 className="flex items-center gap-2 text-sm font-semibold">
        <span aria-hidden="true" className={cn('size-2 shrink-0 rounded-full', groupDots[group])} />
        {notificationCategoryLabels[group]}
      </h3>
      <ul className="divide-y divide-border rounded-lg border border-border bg-surface">
        {items.map((notification) => (
          <li key={notification.id}>
            <NotificationCard notification={notification} />
          </li>
        ))}
      </ul>
    </section>
  );
}
