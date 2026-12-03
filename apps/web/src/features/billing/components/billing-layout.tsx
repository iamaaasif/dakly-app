import Link from 'next/link';
import type { ReactNode } from 'react';

import { cn } from '@dakly/ui/cn';

import { SettingsWorkspace } from '@/components/settings-workspace';

const sections = [
  { title: 'Overview', href: '/billing' },
  { title: 'Usage', href: '/billing/usage' },
  { title: 'Plans', href: '/billing/plans' },
] as const;

export function BillingLayout({
  active,
  children,
}: {
  active: (typeof sections)[number]['title'];
  children: ReactNode;
}) {
  return (
    <SettingsWorkspace active="plan">
      <nav
        aria-label="Billing sections"
        className="grid grid-cols-3 gap-1 rounded-lg bg-neutral-soft p-1"
      >
        {sections.map(({ href, title }) => (
          <Link
            key={href}
            href={href}
            aria-current={title === active ? 'page' : undefined}
            className={cn(
              'rounded-md px-3 py-2.5 text-center text-sm font-medium text-text-muted hover:text-text focus-visible:outline-2 focus-visible:outline-focus',
              title === active && 'bg-surface font-semibold text-text shadow-card',
            )}
          >
            {title}
          </Link>
        ))}
      </nav>
      {children}
    </SettingsWorkspace>
  );
}

export const billingPrimaryAction = 'bg-inverse text-surface hover:bg-inverse/85';
