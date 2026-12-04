'use client';

import type { ComponentProps } from 'react';

import { AppShell } from '@/components/app-shell';
import { ShellCounts } from '@/components/shell-counts';
import { ShopAnnouncements } from '@/features/announcements/shop-announcements';
import { useConversationCounts } from '@/features/chats/api/conversations';
import { useOrders } from '@/features/orders/api/orders';
import { ShopSuspensionNotice } from '@/features/settings/components/shop-suspension-notice';
import { useSessionContext } from '@/lib/session-context';

type Props = ComponentProps<typeof AppShell> & { support: { url: string; phone: string } };

export function AppWorkspace({ support, children, ...props }: Props) {
  const store = useSessionContext(props.initialContext).data?.currentStore;
  const chats = useConversationCounts(Boolean(store?.canViewChats));
  const orders = useOrders({ limit: 1 });
  return (
    <ShellCounts.Provider
      value={{ '/chats': chats.data?.needsYou, '/orders': orders.data?.counts?.to_confirm }}
    >
      <AppShell {...props}>
        <ShopAnnouncements />
        <ShopSuspensionNotice canExport={Boolean(store?.canCloseStore)} support={support} />
        {children}
      </AppShell>
    </ShellCounts.Provider>
  );
}
