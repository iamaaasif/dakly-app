'use client';
import Link from 'next/link';
import type { ComponentProps, ReactNode } from 'react';

import { cn } from '@dakly/ui/cn';

import { toSettingsTab, type SettingsTab } from '../settings-tab';
import { SettingsContent } from './settings-content';
import { UrlLink } from '@/components/url-link';
import { smsAvailable } from '@/lib/messaging-channels';
import { useSessionContext } from '@/lib/session-context';
import { useUrlQuery } from '@/lib/use-url-query';

type SettingsLink = { href: string; label: string; current?: boolean };

// The SMS tab's content comes from the integrations feature, so the page passes it in.
export function SettingsScreen({
  tab: initialTab,
  sms,
  whatsapp,
  notifications,
}: {
  tab: SettingsTab;
  sms?: ReactNode;
  whatsapp?: ReactNode;
  notifications?: ReactNode;
}) {
  const tab = useUrlQuery(initialTab, (raw) => toSettingsTab(raw.tab));
  const { data } = useSessionContext();
  const access = data?.currentStore;
  const account: SettingsLink[] = [
    { href: '/security?tab=profile', label: 'My profile' },
    { href: '/security?tab=two-step', label: 'Security' },
    {
      href: '/settings?tab=notifications',
      label: 'Notifications',
      current: tab === 'notifications',
    },
    { href: '/team/ownership', label: 'Ownership transfer' },
    ...(access?.canApproveSupport
      ? [
          { href: '/support-access', label: 'Support access' },
          { href: '/activity', label: 'Activity log' },
        ]
      : []),
    ...(access?.canCloseStore ? [{ href: '/settings/closure', label: 'Close business' }] : []),
  ];
  const store = storeLinks(tab);
  const subtitle = {
    store: 'Your store details, shown on messages and invoices.',
    sms: 'Manage your SMS sender and sending rules.',
    whatsapp: 'Manage how Dakly sends WhatsApp messages for you.',
    notifications: 'When and where Dakly tells you what needs attention.',
  }[tab];

  return (
    <main className="space-y-6 p-4 md:p-8">
      <div>
        <h1 className="text-page font-bold tracking-tight">Store settings</h1>
        <p className="mt-1 text-sm text-text-muted">{subtitle}</p>
      </div>
      <div className="grid gap-6 md:grid-cols-[14rem_minmax(0,1fr)]">
        <nav aria-label="Settings sections" className="space-y-4">
          <SettingsGroup heading="Account" links={account} />
          {access?.canViewStoreSettings ? <SettingsGroup heading="Store" links={store} /> : null}
        </nav>
        <div className="max-w-4xl">
          <SettingsBody tab={tab} sms={sms} whatsapp={whatsapp} notifications={notifications} />
        </div>
      </div>
    </main>
  );
}

function SettingsBody(props: {
  tab: SettingsTab;
  sms: ReactNode;
  whatsapp: ReactNode;
  notifications: ReactNode;
}) {
  const { tab, sms, whatsapp, notifications } = props;
  const { data } = useSessionContext();
  // Every member has notification choices, so this tab needs no store settings access.
  if (tab === 'notifications') return notifications;
  const access = data?.currentStore;
  if (!access?.canViewStoreSettings)
    return <p role="status">Store details need Store settings access.</p>;
  if (tab === 'sms') return sms;
  if (tab === 'whatsapp') return whatsapp;
  return <SettingsContent />;
}

function SettingsGroup({ heading, links }: { heading: string; links: SettingsLink[] }) {
  return (
    <div className="space-y-1">
      <p className="px-2 text-xs font-semibold tracking-wide text-text-muted uppercase">
        {heading}
      </p>
      <ul className="space-y-1">
        {links.map(({ href, label, current }) => (
          <li key={href}>
            <SettingsAnchor
              href={href}
              aria-current={current ? 'page' : undefined}
              className={cn(
                'flex min-h-10 items-center rounded-md p-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus',
                current
                  ? 'bg-primary-soft font-semibold text-action-hover'
                  : 'hover:bg-surface-muted',
              )}
            >
              {label}
            </SettingsAnchor>
          </li>
        ))}
      </ul>
    </div>
  );
}

// Tabs on this screen change the address in the browser; links to other screens go through Next.js.
function SettingsAnchor({ href, ...rest }: ComponentProps<typeof Link>) {
  const Anchor = String(href).startsWith('/settings') ? UrlLink : Link;
  return <Anchor href={String(href)} {...rest} />;
}

function storeLinks(tab: SettingsTab): SettingsLink[] {
  return [
    { href: '/settings?tab=store', label: 'Store information', current: tab === 'store' },
    ...(smsAvailable
      ? [{ href: '/settings?tab=sms', label: 'SMS settings', current: tab === 'sms' }]
      : []),
    { href: '/settings?tab=whatsapp', label: 'WhatsApp settings', current: tab === 'whatsapp' },
  ];
}
