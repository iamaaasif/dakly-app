'use client';

import {
  Bot,
  CalendarDays,
  ChartLine,
  Layers,
  Megaphone,
  MessageSquare,
  PiggyBank,
  Zap,
} from 'lucide-react';
import Link from 'next/link';
import { useEffect, useRef } from 'react';

import type { AnalyticsView } from '@dakly/contracts/analytics';
import { cn } from '@dakly/ui/cn';

import { analyticsHref } from '../api/analytics-overview';
import { UrlLink } from '@/components/url-link';

const tabs = [
  { id: 'overview', label: 'Sales', icon: ChartLine },
  { id: 'campaigns', label: 'Campaigns', icon: Megaphone },
  { id: 'automations', label: 'Automations', icon: Zap },
  { id: 'channels', label: 'Channels', icon: Layers },
  { id: 'social', label: 'Social posts', icon: CalendarDays },
  { id: 'ai-agent', label: 'AI agent', icon: Bot },
  { id: 'profit', label: 'Profit', icon: PiggyBank },
] as const;

export function AnalyticsTabs({ view, chats = false }: { view: AnalyticsView; chats?: boolean }) {
  const row = useRef<HTMLElement>(null);
  useEffect(() => {
    centerOpenTab(row.current);
    // Web fonts change the tab widths once they load.
    void document.fonts?.ready.then(() => centerOpenTab(row.current));
  }, [view.tab, chats]);
  return (
    <nav
      aria-label="Analytics tabs"
      ref={row}
      className="flex gap-1 overflow-x-auto rounded-lg border border-border bg-surface p-1"
    >
      <Link
        href={analyticsHref(view, '/analytics/chats')}
        aria-current={chats ? 'page' : undefined}
        className={tabClass(chats)}
      >
        <MessageSquare
          aria-hidden="true"
          size={16}
          strokeWidth={1.75}
          className="hidden sm:block"
        />
        Chats
      </Link>
      {tabs.map(({ id, label, icon: Icon }) => {
        const TabLink = chats ? Link : UrlLink;
        return (
          <TabLink
            key={id}
            href={analyticsHref({ ...view, tab: id })}
            aria-current={!chats && view.tab === id ? 'page' : undefined}
            className={tabClass(!chats && view.tab === id)}
          >
            <Icon aria-hidden="true" size={16} strokeWidth={1.75} className="hidden sm:block" />
            {label}
          </TabLink>
        );
      })}
    </nav>
  );
}

function tabClass(active: boolean) {
  return cn(
    'inline-flex min-h-10 shrink-0 items-center gap-2 rounded-md px-3 text-base font-medium text-text-muted hover:bg-surface-hover hover:text-text focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus',
    active && 'bg-primary-soft text-action-hover hover:bg-primary-soft hover:text-action-hover',
  );
}

// On a phone the row scrolls sideways, so the open tab is centred. Only the row scrolls, never the page.
function centerOpenTab(row: HTMLElement | null) {
  const open = row?.querySelector<HTMLElement>('[aria-current="page"]');
  if (row && open) row.scrollLeft = open.offsetLeft - (row.clientWidth - open.offsetWidth) / 2;
}
