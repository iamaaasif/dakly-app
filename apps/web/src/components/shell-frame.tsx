'use client';
import { usePathname } from 'next/navigation';
import { type ReactNode, useState } from 'react';

import type { SessionContext } from '@dakly/contracts/sessions';
import { cn } from '@dakly/ui/cn';

import { AccountMenu } from './account-menu';
import { CollapseNavigation } from './collapse-navigation';
import { DaklyWordmark } from './dakly-wordmark';
import { KeyboardShortcuts } from './keyboard-shortcuts';
import { MobileNavigation } from './mobile-navigation';
import { OfflineNotice } from './offline-notice';
import { ShellNavigation } from './shell-navigation';
import { ShellNavigationCollapse } from './shell-navigation-collapse';
import { StoreRequired } from './store-required';
import { StoreSwitcher } from './store-switcher';

type ShellFrameProps = {
  data: SessionContext;
  blocked: boolean;
  generation: number;
  onSwitch: (id: string) => Promise<void>;
  onSignOut: () => Promise<void>;
  actions: ReactNode;
  children: ReactNode;
};
export function ShellFrame({
  data,
  blocked,
  generation,
  onSwitch,
  onSignOut,
  actions,
  children,
}: ShellFrameProps) {
  const pathname = usePathname();
  // The Inbox asks for the rail; starting there means the server's first paint already has it.
  const [collapsed, setCollapsed] = useState(
    pathname === '/chats' || pathname.startsWith('/chats/'),
  );
  const isInbox = pathname === '/chats' || pathname.startsWith('/chats/');
  const needsStore = !data.currentStore && pathname !== '/security';
  return (
    // The inbox scrolls its own panes, so its frame is exactly the viewport and the page never scrolls.
    <div className={cn('flex flex-col', isInbox ? 'relative h-dvh overflow-hidden' : 'min-h-dvh')}>
      <SkipToContent />
      <KeyboardShortcuts />
      <ShellHeader
        {...{
          data,
          blocked,
          actions,
          onSwitch,
          onSignOut,
          collapsed,
          onCollapse: () => setCollapsed(!collapsed),
        }}
      />
      {!blocked && <OfflineNotice />}
      <div className="flex min-h-0 flex-1">
        <aside
          className={cn(
            'sticky top-[3.5625rem] hidden h-[calc(100dvh-3.5625rem)] shrink-0 border-r border-border bg-surface md:block',
            collapsed ? 'w-16' : 'w-62',
          )}
        >
          <ShellNavigation session={data} collapsed={collapsed} />
        </aside>
        <div
          id="page-content"
          tabIndex={-1}
          className={cn(
            'mx-auto max-w-7xl min-w-0 flex-1 has-[[data-full-width]]:max-w-none',
            isInbox && 'flex flex-col overflow-y-auto',
          )}
          key={`${data.contextTag}:${generation}`}
        >
          <ShellNavigationCollapse value={setCollapsed}>
            {needsStore ? <StoreRequired /> : children}
          </ShellNavigationCollapse>
        </div>
      </div>
    </div>
  );
}

type ShellHeaderProps = Pick<
  ShellFrameProps,
  'data' | 'blocked' | 'actions' | 'onSwitch' | 'onSignOut'
> & { collapsed: boolean; onCollapse: () => void };
function ShellHeader({
  data,
  blocked,
  actions,
  onSwitch,
  onSignOut,
  collapsed,
  onCollapse,
}: ShellHeaderProps) {
  return (
    <header className="relative z-30 flex min-h-[3.5625rem] shrink-0 flex-wrap items-center gap-2 border-b border-border bg-surface px-3 py-2 md:sticky md:top-0 md:h-[3.5625rem] md:flex-nowrap md:gap-3 md:p-0 md:pr-3.5">
      <MobileNavigation session={data} blocked={blocked} onSignOut={onSignOut} />
      <ShellLogo collapsed={collapsed} onCollapse={onCollapse} />
      <div className="order-last w-full min-w-0 md:order-none md:w-64 md:shrink-0">
        <StoreSwitcher session={data} onSwitch={onSwitch} />
      </div>
      <div className="ml-auto flex shrink-0 items-center gap-2">
        {actions}
        <AccountMenu user={data.user} onSignOut={onSignOut} />
      </div>
    </header>
  );
}

// The header and sidebar share their desktop edge.
function ShellLogo({ collapsed, onCollapse }: { collapsed: boolean; onCollapse: () => void }) {
  return (
    <div
      className={cn(
        'flex min-w-0 items-center justify-between gap-2 md:h-full md:shrink-0 md:border-r md:border-border md:px-3.5',
        collapsed ? 'md:w-16 md:justify-center md:px-0' : 'md:w-62',
      )}
    >
      <div className={cn(collapsed && 'md:hidden')}>
        <DaklyWordmark />
      </div>
      <div className="hidden md:block">
        <CollapseNavigation collapsed={collapsed} onCollapse={onCollapse} />
      </div>
    </div>
  );
}

function SkipToContent() {
  return (
    <a
      href="#page-content"
      className="sr-only focus:not-sr-only focus:absolute focus:z-50 focus:bg-surface focus:p-4"
    >
      Skip to content
    </a>
  );
}
