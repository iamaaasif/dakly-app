import { HydrationBoundary } from '@tanstack/react-query';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import type { ReactNode } from 'react';

import { AppWorkspace } from './app-workspace';
import { AskDaklyButton } from '@/features/assistant/components/ask-dakly-button';
import { conversationCountsQuery } from '@/features/chats/api/conversations';
import { NotificationBell } from '@/features/notifications/components/notification-bell';
import { ordersListQuery } from '@/features/orders/api/orders';
import { requireSession } from '@/lib/require-session';
import { prefetchStoreQueries } from '@/lib/server-store-queries';
import { webSupportWhatsapp } from '@/platform/config/env';

export default async function AppLayout({ children }: { children: ReactNode }) {
  const session = await requireSession();
  const path = ((await headers()).get('x-dakly-path') ?? '').split('?')[0];
  // A user with no shop at all creates one in onboarding; the redirect happens before any paint.
  if (!session.hasMemberships && path !== '/security') redirect('/sign-up/business');
  // The sidebar badges need these on every page, so they come with the first HTML.
  const shellCounts = await prefetchStoreQueries(session, (client, request, tag) => [
    ...(session.currentStore?.canViewChats
      ? [client.prefetchQuery(conversationCountsQuery(request, tag))]
      : []),
    ...(session.currentStore?.canViewOrders
      ? [client.prefetchQuery(ordersListQuery(request, tag, { limit: 1 }))]
      : []),
  ]);
  return (
    <HydrationBoundary state={shellCounts}>
      <AppWorkspace
        initialContext={session}
        support={webSupportWhatsapp()}
        actions={
          <>
            <AskDaklyButton />
            <NotificationBell />
          </>
        }
      >
        {children}
      </AppWorkspace>
    </HydrationBoundary>
  );
}
