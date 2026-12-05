'use client';

import { useSyncExternalStore } from 'react';

function subscribeToConnection(onChange: () => void) {
  window.addEventListener('online', onChange);
  window.addEventListener('offline', onChange);
  return () => {
    window.removeEventListener('online', onChange);
    window.removeEventListener('offline', onChange);
  };
}

export function OfflineNotice() {
  const online = useSyncExternalStore(
    subscribeToConnection,
    () => window.navigator.onLine,
    () => true,
  );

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
