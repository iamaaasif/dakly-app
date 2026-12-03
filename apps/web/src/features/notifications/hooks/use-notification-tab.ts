import { usePathname, useRouter, useSearchParams } from 'next/navigation';

import type { NotificationCategory } from '@dakly/contracts/notifications';
import { notificationCategories } from '@dakly/contracts/platform';

export type NotificationTab = 'all' | NotificationCategory;
export type NotificationView = 'todo' | 'done';

export const notificationTabs: NotificationTab[] = ['all', ...notificationCategories];
export const notificationCategoryLabels: Record<NotificationCategory, string> = {
  fix_now: 'Fix now',
  sell_more: 'Ways to sell more',
  activity: 'Activity',
  billing: 'Billing',
  security: 'Security',
};

// Links can open the sheet at a particular category and status.
export function useNotificationTab() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const value = searchParams.get('notifications');
  const tab = notificationTabs.find((item) => item === value) ?? null;
  const view: NotificationView = searchParams.get('notificationView') === 'done' ? 'done' : 'todo';

  function replaceQuery(query: URLSearchParams) {
    const search = query.toString();
    router.replace(search ? `${pathname}?${search}` : pathname, { scroll: false });
  }

  function changeTab(next: NotificationTab | null) {
    const query = new URLSearchParams(searchParams);
    if (next) {
      query.set('notifications', next);
    } else {
      query.delete('notifications');
      query.delete('notificationView');
    }
    replaceQuery(query);
  }

  function changeView(next: NotificationView) {
    const query = new URLSearchParams(searchParams);
    if (next === 'done') query.set('notificationView', 'done');
    else query.delete('notificationView');
    replaceQuery(query);
  }

  return { tab, changeTab, view, changeView };
}
