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

export function useBrowserOnline() {
  return useSyncExternalStore(
    subscribeToConnection,
    () => window.navigator.onLine,
    () => true,
  );
}
