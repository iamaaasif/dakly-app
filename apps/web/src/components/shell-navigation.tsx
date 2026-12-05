'use client';
import {
  CirclePlay,
  Wallet,
  Bot,
  CalendarDays,
  ChartLine,
  Contact,
  House,
  Layers,
  MessageSquare,
  Megaphone,
  Package,
  PenLine,
  Plug,
  Send,
  Settings,
  Store,
  Truck,
  Users,
  UsersRound,
  Zap,
  type LucideIcon,
} from 'lucide-react';
import Link, { useLinkStatus } from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import { useContext, useId } from 'react';

import type { SessionContext } from '@dakly/contracts/sessions';
import { cn } from '@dakly/ui/cn';

import { ShellCounts } from './shell-counts';

type NavigationLink = {
  href: string;
  label: string;
  icon: LucideIcon;
  visible?: boolean;
  count?: number;
  related?: string[];
  relatedTabs?: string[];
  // Screens under href (a product page under /products) keep this link highlighted.
  nested?: boolean;
};
type NavigationGroup = { heading: string; links: NavigationLink[] };

type ShellNavigationProps = {
  session: SessionContext;
  collapsed?: boolean;
  onNavigate?: () => void;
};
export function ShellNavigation({ session, collapsed, onNavigate }: ShellNavigationProps) {
  const counts = useContext(ShellCounts);
  const groups = navigationGroups(session)
    .map((group) => ({
      ...group,
      links: group.links
        .filter((link) => link.visible)
        .map((link) => ({ ...link, count: counts[link.href] })),
    }))
    .filter((group) => group.links.length > 0);

  return (
    <nav aria-label="Main navigation" className="flex h-full min-h-0 min-w-0 flex-col">
      <NavigationGroups groups={groups} collapsed={collapsed} onNavigate={onNavigate} />
    </nav>
  );
}

function NavigationItem({
  href,
  label,
  count,
  icon: Icon,
  related,
  relatedTabs,
  nested,
  collapsed,
  onNavigate,
}: NavigationLink & Pick<ShellNavigationProps, 'collapsed' | 'onNavigate'>) {
  const current = currentState(
    { href, related, relatedTabs, nested },
    usePathname(),
    useSearchParams(),
  );
  return (
    <Link
      href={href}
      onClick={onNavigate}
      title={collapsed ? label : undefined}
      aria-current={current}
      className={cn(
        'flex min-h-10 min-w-10 items-center gap-3 rounded-md px-3 text-text hover:text-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus max-md:min-h-11',
        collapsed && 'justify-center px-0',
        current === 'page' && 'bg-primary-soft font-semibold text-action-hover',
        current === 'location' && 'font-semibold text-action-hover hover:bg-surface-muted',
        !current && 'hover:bg-surface-muted',
        'has-data-[pending=true]:bg-primary-soft has-data-[pending=true]:font-semibold has-data-[pending=true]:text-action-hover',
      )}
    >
      <NavigationLinkContent icon={Icon} label={label} collapsed={collapsed} />
      {Boolean(count) && !collapsed && (
        <span className="ml-auto grid min-h-5 min-w-5 place-items-center rounded-full bg-action px-1 text-xs font-semibold text-on-primary tabular-nums">
          <span aria-hidden="true">{count}</span>
        </span>
      )}
    </Link>
  );
}

// useLinkStatus only works below a Link. The pending flag lets the link highlight on the click,
// before the next screen has arrived.
function NavigationLinkContent({
  icon: Icon,
  label,
  collapsed,
}: { icon: LucideIcon; label: string } & Pick<ShellNavigationProps, 'collapsed'>) {
  const { pending } = useLinkStatus();
  return (
    <>
      <Icon aria-hidden="true" size={16} strokeWidth={1.75} className="shrink-0 text-current/75" />
      <span className={cn(collapsed && 'sr-only')} data-pending={pending}>
        {label}
      </span>
    </>
  );
}

export function navigationGroups(session: SessionContext): NavigationGroup[] {
  const store = session.currentStore;
  return [
    {
      heading: 'Workspace',
      links: [
        { href: '/dashboard', label: 'Dashboard', icon: House, visible: Boolean(store) },
        {
          href: '/chats',
          label: 'Chats',
          icon: MessageSquare,
          visible: store?.canViewChats,
          nested: true,
        },
        {
          href: '/customers',
          label: 'All customers',
          icon: Users,
          visible: store?.canViewCustomers,
          nested: true,
        },
        { href: '/contacts', label: 'Contacts', icon: Contact, visible: store?.canViewCustomers },
        { href: '/segments', label: 'Segments', icon: Layers, visible: store?.canViewSegments },
        { href: '/ai-agent', label: 'Sales Agent', icon: Bot, visible: store?.canViewChats },
      ],
    },
    commerceGroup(store),
    growthGroup(store),
    manageGroup(store),
    {
      heading: 'Support',
      links: [
        { href: '/video-guide', label: 'Video guide', icon: CirclePlay, visible: Boolean(store) },
      ],
    },
  ];
}

function commerceGroup(store: SessionContext['currentStore']): NavigationGroup {
  return {
    heading: 'Commerce',
    links: [
      {
        href: '/orders',
        label: 'Orders',
        icon: Truck,
        visible: store?.canViewOrders,
        nested: true,
      },
      {
        href: '/due-book',
        label: 'Due book',
        icon: Wallet,
        visible: store?.canViewDueBook,
        nested: true,
      },
      {
        href: '/products',
        label: 'Products',
        icon: Package,
        visible: store?.canViewProducts,
        nested: true,
      },
    ],
  };
}

function growthGroup(store: SessionContext['currentStore']): NavigationGroup {
  const social = store?.canViewSocial;
  return {
    heading: 'Growth',
    links: [
      {
        href: '/campaigns',
        label: 'Campaigns',
        icon: Megaphone,
        visible: store?.canViewCampaigns,
        nested: true,
      },
      {
        href: '/automations',
        label: 'Automations',
        icon: Zap,
        visible: store?.canViewAutomations,
        nested: true,
      },
      { href: '/social', label: 'Social hub', icon: Send, visible: social },
      {
        href: '/social/posts',
        label: 'My posts',
        icon: CalendarDays,
        visible: social,
        nested: true,
      },
      {
        href: '/content-studio',
        label: 'AI Content Studio',
        icon: PenLine,
        visible: social,
        nested: true,
      },
      {
        href: '/analytics',
        label: 'Reports',
        icon: ChartLine,
        visible: store?.canViewAnalytics,
        nested: true,
      },
    ],
  };
}

function manageGroup(store: SessionContext['currentStore']): NavigationGroup {
  return {
    heading: 'Manage',
    links: [
      {
        href: '/settings?tab=store',
        label: 'Store settings',
        icon: Store,
        relatedTabs: ['', 'sms', 'whatsapp'],
        visible: store?.canViewStoreSettings,
      },
      {
        href: '/team',
        label: 'Team and permissions',
        icon: UsersRound,
        visible: store?.canViewTeam,
        nested: true,
      },
      {
        href: '/integrations',
        label: 'Integrations',
        icon: Plug,
        visible: store?.canViewStoreSettings,
      },
      {
        href: '/billing',
        label: 'Billing',
        icon: Wallet,
        visible: store?.canViewBilling,
        nested: true,
      },
      {
        href: '/settings?tab=stores',
        label: 'Settings',
        icon: Settings,
        relatedTabs: ['notifications'],
        visible: Boolean(store),
        related: ['/security', '/support-access', '/activity', '/extensions'],
      },
    ],
  };
}

function NavigationGroups({
  groups,
  collapsed,
  onNavigate,
}: { groups: NavigationGroup[] } & Pick<ShellNavigationProps, 'collapsed' | 'onNavigate'>) {
  const groupId = useId();
  return (
    // Relative keeps the collapsed rail's screen-reader labels inside this scroll box.
    <div
      className={cn(
        'relative min-h-0 flex-1 overflow-y-auto p-3',
        collapsed ? 'space-y-2' : 'space-y-5',
      )}
    >
      {groups.map((group, index) => (
        <div
          key={group.heading}
          role="group"
          aria-labelledby={`${groupId}-${index}`}
          // The rail has no room for headings, so a rule separates the groups instead.
          className={cn('space-y-1', collapsed && index > 0 && 'border-t border-border pt-2')}
        >
          <p
            id={`${groupId}-${index}`}
            className={cn(
              'px-3 pt-2 text-xs font-medium text-text-muted uppercase',
              collapsed && 'sr-only',
            )}
          >
            {group.heading}
          </p>
          {group.links.map((link) => (
            <NavigationItem
              key={link.href}
              {...link}
              collapsed={collapsed}
              onNavigate={onNavigate}
            />
          ))}
        </div>
      ))}
    </div>
  );
}

// A link with a tab is the page only on that tab. A link that owns several screens (Settings)
// is the page on its own path without a tab, and the location on the screens it leads to.
export function currentState(
  {
    href,
    related,
    relatedTabs,
    nested,
  }: Pick<NavigationLink, 'href' | 'related' | 'relatedTabs' | 'nested'>,
  pathname: string,
  search: Pick<URLSearchParams, 'get'>,
) {
  const link = new URL(href, 'http://link.invalid');
  const path = link.pathname;
  const linkParams = [...link.searchParams];
  if (nested && pathname.startsWith(`${path}/`)) return 'page';
  if (pathname !== path) return related?.includes(pathname) ? 'location' : undefined;
  if (linkParams.length) return tabState(linkParams, search, relatedTabs);
  return related && search.get('tab') ? 'location' : 'page';
}

function tabState(
  params: [string, string][],
  search: Pick<URLSearchParams, 'get'>,
  relatedTabs?: string[],
) {
  if (params.every(([key, value]) => search.get(key) === value)) return 'page';
  return relatedTabs?.includes(search.get('tab') ?? '') ? 'location' : undefined;
}
