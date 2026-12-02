'use client';

import { Settings } from 'lucide-react';
import Link from 'next/link';
import { useContext } from 'react';

import { Button, buttonVariants } from '@dakly/ui/button';
import { cn } from '@dakly/ui/cn';
import { Sheet } from '@dakly/ui/sheet';
import { TabCount, Tabs, TabsContent, TabsList, TabsTrigger } from '@dakly/ui/tabs';

import { useMarkAllNotificationsSeen } from '../api/mark-all-notifications-seen';
import {
  notificationCategoryLabels,
  notificationTabs,
  type NotificationTab,
  type NotificationView,
} from '../hooks/use-notification-tab';
import { NotificationList } from './notification-list';
import { SessionInteraction } from '@/components/session-interaction';

const segmentedTrigger =
  'mb-0 min-w-28 justify-center rounded-md text-sm after:hidden data-[state=active]:bg-surface data-[state=active]:shadow-card';

type NotificationSheetProps = {
  tab: NotificationTab;
  onTab: (tab: NotificationTab) => void;
  view: NotificationView;
  onView: (view: NotificationView) => void;
  unread: string | null;
  onClose: () => void;
};

export function NotificationSheet({
  tab,
  onTab,
  view,
  onView,
  unread,
  onClose,
}: NotificationSheetProps) {
  // The sheet renders outside the hidden shell, so it hides itself while the session is checked.
  const isBlocked = useContext(SessionInteraction);
  return (
    <Sheet
      open={!isBlocked}
      side="right"
      width="large"
      title="Notifications"
      onClose={onClose}
      footer={<NotificationFooter unread={unread} />}
    >
      <Tabs
        value={view}
        activationMode="manual"
        onValueChange={(value) => onView(value === 'done' ? 'done' : 'todo')}
      >
        <NotificationStatusBar unread={unread} />
        <TabsContent value={view} className="pt-3">
          <NotificationCategories tab={tab} onTab={onTab} view={view} />
        </TabsContent>
      </Tabs>
    </Sheet>
  );
}

function NotificationStatusBar({ unread }: { unread: string | null }) {
  const hasUnread = Boolean(unread && unread !== '0');
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-y border-border py-3">
      <TabsList
        aria-label="Notification status"
        className="w-fit gap-0 rounded-lg border-0 bg-neutral-soft p-1"
      >
        <TabsTrigger value="todo" className={segmentedTrigger}>
          To do
          {hasUnread ? (
            <TabCount>
              {unread}
              <span className="sr-only"> unread</span>
            </TabCount>
          ) : null}
        </TabsTrigger>
        <TabsTrigger value="done" className={segmentedTrigger}>
          Done
        </TabsTrigger>
      </TabsList>
      <Link
        href="/settings?tab=notifications"
        className={cn(buttonVariants({ variant: 'secondary' }), 'text-sm')}
      >
        <Settings size={16} strokeWidth={1.75} aria-hidden="true" />
        Notification settings
      </Link>
    </div>
  );
}

function NotificationCategories({
  tab,
  onTab,
  view,
}: Pick<NotificationSheetProps, 'tab' | 'onTab' | 'view'>) {
  return (
    <Tabs
      value={tab}
      activationMode="manual"
      onValueChange={(value) => {
        const category = notificationTabs.find((item) => item === value);
        if (category) onTab(category);
      }}
    >
      <TabsList aria-label="Notification categories">
        {notificationTabs.map((item) => (
          <TabsTrigger className="text-sm" key={item} value={item}>
            {item === 'all' ? 'All categories' : notificationCategoryLabels[item]}
          </TabsTrigger>
        ))}
      </TabsList>
      <TabsContent value={tab}>
        <NotificationList category={tab === 'all' ? undefined : tab} view={view} />
      </TabsContent>
    </Tabs>
  );
}

function NotificationFooter({ unread }: { unread: string | null }) {
  const markAllSeen = useMarkAllNotificationsSeen();
  const hasUnread = Boolean(unread && unread !== '0');
  return (
    <div className="flex flex-wrap items-center gap-x-3">
      <Button
        variant="link"
        disabled={!hasUnread}
        loading={markAllSeen.isPending}
        onClick={() => markAllSeen.mutate()}
      >
        Mark all as read
      </Button>
      {markAllSeen.error ? (
        <p role="alert" className="text-sm text-danger">
          {markAllSeen.error.message}
        </p>
      ) : null}
    </div>
  );
}
