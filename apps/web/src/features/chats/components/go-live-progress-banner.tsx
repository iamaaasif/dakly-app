'use client';
import { Rocket } from 'lucide-react';
import Link from 'next/link';

import { buttonVariants } from '@dakly/ui/button';

import { agentHref } from '../agent-tabs';
import { useGoLiveProgress } from '../go-live-progress';

export function GoLiveProgressBanner() {
  const progress = useGoLiveProgress();
  if (!progress.loaded || progress.isLive) return null;
  return (
    <div
      role="status"
      className="flex flex-wrap items-center gap-2 rounded-md border border-border bg-warning-soft px-3.5 py-2.5 text-sm"
    >
      <Rocket aria-hidden="true" size={16} strokeWidth={1.75} />
      <p className="min-w-48 flex-1 font-medium">
        Not live yet, {progress.doneCount} of {progress.checks.length} done
      </p>
      <Link
        href={agentHref({ tab: 'go-live' })}
        className={buttonVariants({ variant: 'secondary', size: 'sm' })}
      >
        Go live
      </Link>
    </div>
  );
}
