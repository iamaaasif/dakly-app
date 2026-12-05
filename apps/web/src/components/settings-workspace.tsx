'use client';
import {
  Activity,
  Banknote,
  Bell,
  FileText,
  Link2,
  LogOut,
  MessageSquare,
  Puzzle,
  Shield,
  Store,
  UsersRound,
  UserRound,
  Zap,
  type LucideIcon,
} from 'lucide-react';
import Link from 'next/link';
import { useContext, type ReactNode } from 'react';

import type { SessionContext } from '@dakly/contracts/sessions';
import { cn } from '@dakly/ui/cn';
import { PageHeader } from '@dakly/ui/page-header';

import { SessionActions } from '@/components/session-actions';
import { UrlLink } from '@/components/url-link';
import { smsAvailable } from '@/lib/messaging-channels';
import { useSessionContext } from '@/lib/session-context';

type WorkspacePage =
  | 'stores'
  | 'store'
  | 'sms'
  | 'whatsapp'
  | 'notifications'
  | 'profile'
  | 'security'
  | 'extensions'
  | 'plan'
  | 'invoices'
  | 'shop-payments';
type SectionLink = { page?: WorkspacePage; href: string; label: string; icon: LucideIcon };

export function SettingsWorkspace({
  active,
  children,
  localTabs = false,
}: {
  active: WorkspacePage;
  children: ReactNode;
  localTabs?: boolean;
}) {
  return (
    <main className="mx-auto w-full max-w-7xl space-y-4 overflow-x-clip px-4 py-6 md:px-8 lg:px-12">
      <PageHeader
        title="Settings"
        description="Your account, security, billing and store details."
      />
      <div className="grid min-w-0 gap-4 md:grid-cols-[11rem_minmax(0,1fr)] lg:grid-cols-[14rem_minmax(0,1fr)] lg:gap-5">
        <SettingsNavigation active={active} localTabs={localTabs} />
        <div className="min-w-0 space-y-4">{children}</div>
      </div>
    </main>
  );
}

function SettingsGroup({
  heading,
  links,
  active,
  localTabs,
}: {
  heading: string;
  links: SectionLink[];
  active: WorkspacePage;
  localTabs: boolean;
}) {
  return (
    <div className="shrink-0 space-y-1">
      <p className="px-3 text-xs font-semibold tracking-wide text-text-muted uppercase">
        {heading}
      </p>
      <ul className="flex gap-1 md:block">
        {links.map(({ page, href, label, icon: Icon }) => {
          const Anchor = localTabs && href.startsWith('/settings?') ? UrlLink : Link;
          return (
            <li key={href}>
              <Anchor
                href={href}
                aria-current={active === page ? 'page' : undefined}
                className={cn(
                  'flex min-h-10 items-center gap-2 rounded-md px-3 text-sm whitespace-nowrap focus-visible:outline-2 focus-visible:outline-focus max-md:min-h-11 md:whitespace-normal',
                  active === page
                    ? 'bg-primary-soft font-semibold text-action-hover'
                    : 'text-text-secondary hover:bg-surface-muted hover:text-text',
                )}
              >
                <Icon className="shrink-0" size={16} strokeWidth={1.75} aria-hidden="true" />
                {label}
              </Anchor>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

const billingLinks: SectionLink[] = [
  { page: 'plan', href: '/billing', label: 'Plan and usage', icon: Zap },
  {
    page: 'invoices',
    href: '/billing/invoices',
    label: 'Payments and invoices',
    icon: FileText,
  },
  { page: 'shop-payments', href: '/billing/shop-payments', label: 'Shop payments', icon: Banknote },
];

function accountLinks(store: SessionContext['currentStore']) {
  const account: SectionLink[] = [
    { page: 'stores', href: '/settings?tab=stores', label: 'Stores', icon: Store },
    { page: 'profile', href: '/security?tab=profile', label: 'My profile', icon: UserRound },
    { page: 'security', href: '/security?tab=two-step', label: 'Security', icon: Shield },
    {
      page: 'notifications',
      href: '/settings?tab=notifications',
      label: 'Notifications',
      icon: Bell,
    },
  ];
  if (store?.canViewStoreSettings)
    account.push({ page: 'extensions', href: '/extensions', label: 'Extensions', icon: Puzzle });
  return account;
}

function storeLinks(store: SessionContext['currentStore']) {
  const details: SectionLink[] = [];
  if (store?.canViewStoreSettings) {
    details.push({
      page: 'store',
      href: '/settings?tab=store',
      label: 'Store information',
      icon: Store,
    });
    if (smsAvailable)
      details.push({
        page: 'sms',
        href: '/settings?tab=sms',
        label: 'SMS settings',
        icon: MessageSquare,
      });
    details.push({
      page: 'whatsapp',
      href: '/settings?tab=whatsapp',
      label: 'WhatsApp settings',
      icon: MessageSquare,
    });
  }
  if (store)
    details.push({ href: '/team/ownership', label: 'Ownership transfer', icon: UsersRound });
  if (store?.canApproveSupport)
    details.push(
      { href: '/support-access', label: 'Support access', icon: Link2 },
      { href: '/activity', label: 'Activity log', icon: Activity },
    );
  if (store?.canCloseStore)
    details.push({ href: '/settings/closure', label: 'Close business', icon: Store });

  return details;
}

function SettingsNavigation({ active, localTabs }: { active: WorkspacePage; localTabs: boolean }) {
  const { data } = useSessionContext();
  const actions = useContext(SessionActions);
  const store = data?.currentStore ?? null;
  const details = storeLinks(store);
  return (
    <nav
      aria-label="Settings sections"
      className="flex min-w-0 gap-4 overflow-x-auto pb-2 md:block md:space-y-4 md:overflow-visible"
    >
      <SettingsGroup
        heading="Account"
        links={accountLinks(store)}
        active={active}
        localTabs={localTabs}
      />
      {store?.canViewBilling ? (
        <SettingsGroup
          heading="Billing"
          links={billingLinks}
          active={active}
          localTabs={localTabs}
        />
      ) : null}
      {details.length ? (
        <SettingsGroup heading="Store" links={details} active={active} localTabs={localTabs} />
      ) : null}
      {actions ? (
        <div className="flex items-end md:border-t md:border-border md:pt-3">
          <button
            type="button"
            className="flex min-h-10 w-full shrink-0 items-center gap-2 rounded-md px-3 text-sm font-medium whitespace-nowrap text-danger hover:bg-danger-soft focus-visible:outline-2 focus-visible:outline-focus max-md:min-h-11"
            onClick={() => void actions.onSignOut()}
          >
            <LogOut size={16} aria-hidden="true" /> Sign out
          </button>
        </div>
      ) : null}
    </nav>
  );
}
