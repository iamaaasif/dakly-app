import Link from 'next/link';
import type { ReactNode } from 'react';

import { cn } from '@dakly/ui/cn';
import { PageHeader } from '@dakly/ui/page-header';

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
    <main className="mx-auto w-full max-w-[960px] space-y-5 px-4 py-6 md:px-10 md:py-8">
      <PageHeader title="Billing" description="Manage your plan, usage and payments." />
      <nav
        aria-label="Billing sections"
        className="grid grid-cols-3 gap-1 rounded-lg bg-surface-muted p-1"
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
    </main>
  );
}

export const billingPrimaryAction = 'bg-inverse text-surface hover:bg-inverse/85';
