'use client';
import { Bell } from 'lucide-react';
import dynamic from 'next/dynamic';

import { Button } from '@dakly/ui/button';

import { useUnreadNotifications } from '../api/unread-notifications';
import { useEventStream } from '../hooks/use-event-stream';
import { useNotificationTab } from '../hooks/use-notification-tab';
import { useSessionContext } from '@/lib/session-context';

// The list is only needed once the bell is opened; the unread count above stays in the first load.
const NotificationSheet = dynamic(() =>
  import('./notification-sheet').then((m) => m.NotificationSheet),
);

export function NotificationBell() {
  const { data } = useSessionContext();
  return data?.currentStore ? <StoreNotificationBell /> : null;
}

function StoreNotificationBell() {
  useEventStream();
  const unread = useUnreadNotifications();
  const { tab, changeTab, view, changeView } = useNotificationTab();
  const count = unread.data
    ? `${unread.data.items.length}${unread.data.nextCursor ? '+' : ''}`
    : null;
  const label = count ? `Open notifications, ${count} unread` : 'Open notifications';
  return (
    <>
      <Button
        variant="secondary"
        className="relative shrink-0 px-2"
        aria-label={label}
        onClick={() => changeTab('all')}
      >
        <Bell aria-hidden="true" size={20} />
        {count && count !== '0' ? (
          <span
            aria-hidden="true"
            className="absolute -top-1.5 -right-1.5 min-w-5 rounded-full bg-danger px-1 text-center text-xs leading-5 font-semibold text-on-primary tabular-nums"
          >
            {count}
          </span>
        ) : null}
      </Button>
      {tab ? (
        <NotificationSheet
          tab={tab}
          onTab={changeTab}
          view={view}
          onView={changeView}
          unread={count}
          onClose={() => changeTab(null)}
        />
      ) : null}
    </>
  );
}
