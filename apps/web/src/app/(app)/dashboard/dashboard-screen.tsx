'use client';

import type { ComponentProps } from 'react';

import { useConversationCounts } from '@/features/chats/api/conversations';
import { Dashboard } from '@/features/dashboard/components/dashboard';
import { useDueSummary } from '@/features/due-book/api/due-summary';
import { useOrders } from '@/features/orders/api/orders';
import { useSetupChecklist } from '@/features/setup-guide/api/setup-checklist';
import { useSessionContext } from '@/lib/session-context';

export function DashboardScreen(
  props: Omit<ComponentProps<typeof Dashboard>, 'activity' | 'activityLoading'>,
) {
  const { data } = useSessionContext();
  const store = data?.currentStore;
  const chats = useConversationCounts(Boolean(store?.canViewChats));
  const orders = useOrders({ limit: 1 });
  const due = useDueSummary(Boolean(store?.canViewDueBook));
  const counts = orders.data?.counts;
  const setup = useSetupChecklist(Boolean(store));
  return (
    <Dashboard
      {...props}
      activityLoading={[chats, orders, due, setup].some((query) => query.isLoading)}
      activity={{
        chatsWaiting: chats.data?.needsYou,
        ordersToConfirm: counts?.to_confirm,
        ordersToPack: counts?.to_pack,
        due: due.data,
      }}
    />
  );
}
