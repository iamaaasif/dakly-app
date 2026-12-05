import Link from 'next/link';
import type { ReactNode, Ref } from 'react';

import { cn } from '@dakly/ui/cn';
import { PageHeader } from '@dakly/ui/page-header';

type StaffPageProps = {
  title: string;
  description?: ReactNode;
  actions?: ReactNode;
  titleRef?: Ref<HTMLHeadingElement>;
  backHref?: string;
  backLabel?: string;
  width?: 'narrow' | 'medium' | 'wide';
  children: ReactNode;
};

const widths = { narrow: 'max-w-2xl', medium: 'max-w-4xl', wide: 'max-w-6xl' } as const;

// One page shell for every staff screen. On phones, controls inside get a 44 px tap target.
export function StaffPage({
  title,
  description,
  actions,
  titleRef,
  backHref = '/',
  backLabel = 'Staff home',
  width = 'medium',
  children,
}: StaffPageProps) {
  return (
    <main
      className={cn(
        'mx-auto space-y-6 px-4 py-4 md:px-6 md:py-8',
        'max-sm:[&_button:not([role=checkbox]):not([role=switch])]:min-h-11 max-sm:[&_input:not([type=checkbox])]:min-h-11 max-sm:[&_select]:min-h-11',
        widths[width],
      )}
    >
      <div className="space-y-2">
        <BackLink href={backHref}>{backLabel}</BackLink>
        <PageHeader title={title} description={description} actions={actions} titleRef={titleRef} />
      </div>
      {children}
    </main>
  );
}

export function BackLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link
      href={href}
      className="-ml-1 inline-flex min-h-11 items-center gap-1 rounded-sm px-1 text-sm font-medium text-action hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus md:min-h-9"
    >
      <span aria-hidden="true">←</span>
      {children}
    </Link>
  );
}
