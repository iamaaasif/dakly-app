'use client';

import { useBrowserOnline } from '@/lib/use-browser-online';

export function OfflineNotice() {
  const online = useBrowserOnline();

  return (
    <div
      aria-live="polite"
      aria-atomic="true"
      className={
        online ? 'sr-only' : 'shrink-0 border-b border-border bg-warning-soft px-4 py-2 text-sm'
      }
    >
      {online ? null : 'You’re offline. Check your internet connection.'}
    </div>
  );
}
