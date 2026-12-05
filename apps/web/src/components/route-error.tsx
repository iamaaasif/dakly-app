'use client';
import { TriangleAlert } from 'lucide-react';

import { Button } from '@dakly/ui/button';
import { EmptyState } from '@dakly/ui/empty-state';

type RouteErrorProps = { error: Error & { digest?: string }; reset: () => void };

// Shown inside the shell, so the menu and shop switcher stay usable while one page recovers.
export function RouteError({ error, reset }: RouteErrorProps) {
  return (
    <main role="alert" className="p-4 md:p-8">
      <EmptyState
        icon={TriangleAlert}
        title="This page could not load"
        description={
          <>
            Nothing you saved is lost. Check your connection and try again.
            <span lang="bn" className="mt-1 block leading-relaxed">
              পেজটি লোড হয়নি। আপনার সব সংরক্ষিত তথ্য নিরাপদ আছে। ইন্টারনেট দেখে আবার চেষ্টা করুন।
            </span>
            {error.digest ? (
              <span className="mt-2 block text-xs">Reference: {error.digest}</span>
            ) : null}
          </>
        }
        action={<Button onClick={reset}>Try again · আবার চেষ্টা করুন</Button>}
      />
    </main>
  );
}
