'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { ComponentProps } from 'react';

import { AppShell } from '@/components/app-shell';
import { ShellCounts } from '@/components/shell-counts';
import { useConversationCounts } from '@/features/chats/api/conversations';
import { useOrders } from '@/features/orders/api/orders';
import { useStoreClosure } from '@/features/settings/api/store-closure';
import { useSessionContext } from '@/lib/session-context';

type Props = ComponentProps<typeof AppShell> & { support: { url: string; phone: string } };

export function AppWorkspace({ support, children, ...props }: Props) {
  const pathname = usePathname();
  const store = useSessionContext(props.initialContext).data?.currentStore;
  const closure = useStoreClosure();
  const chats = useConversationCounts(Boolean(store?.canViewChats));
  const orders = useOrders({ limit: 1 });
  return (
    <ShellCounts.Provider
      value={{ '/chats': chats.data?.needsYou, '/orders': orders.data?.counts?.to_confirm }}
    >
      <AppShell {...props}>
        {closure.data?.status === 'suspended' ? (
          <section aria-label="Shop suspension" className="border-b border-danger px-4 py-3">
            <div role="status">
              <p className="font-semibold text-danger">This shop is suspended</p>
              {closure.data.suspendedReason ? (
                <p className="wrap-break-word">{closure.data.suspendedReason}</p>
              ) : null}
            </div>
            <div className="flex flex-wrap gap-x-4">
              <a
                className="inline-flex min-h-10 items-center text-action underline"
                href={support.url}
              >
                Dakly support on WhatsApp · {support.phone}
              </a>
              {store?.canCloseStore && pathname !== '/settings/closure' ? (
                <Link
                  href="/settings/closure"
                  className="inline-flex min-h-10 items-center text-action underline"
                >
                  Export shop data
                </Link>
              ) : null}
            </div>
          </section>
        ) : null}
        {children}
      </AppShell>
    </ShellCounts.Provider>
  );
}
