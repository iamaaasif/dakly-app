'use client';

import type { ComponentProps } from 'react';

import { AppShell } from '@/components/app-shell';
import { ShellCounts } from '@/components/shell-counts';
import { useConversationCounts } from '@/features/chats/api/conversations';
import { useOrders } from '@/features/orders/api/orders';
import { useSessionContext } from '@/lib/session-context';

export function AppWorkspace(props: ComponentProps<typeof AppShell>) {
  const store = useSessionContext(props.initialContext).data?.currentStore;
  const chats = useConversationCounts(Boolean(store?.canViewChats));
  const orders = useOrders({ limit: 1 });
  return (
    <ShellCounts.Provider
      value={{ '/chats': chats.data?.needsYou, '/orders': orders.data?.counts?.to_confirm }}
    >
      <AppShell {...props} />
    </ShellCounts.Provider>
  );
}
