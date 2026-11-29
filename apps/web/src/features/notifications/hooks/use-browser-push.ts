'use client';
import { useCallback, useEffect, useState } from 'react';

import type {
  PushPublicKeyResponse,
  PushSubscriptionResponse,
} from '@dakly/contracts/notifications';

import { useSessionContext } from '@/lib/session-context';
import { useStoreRequest } from '@/lib/store-request';

export type BrowserPushState = 'checking' | 'unsupported' | 'blocked' | 'off' | 'on';

const workerPath = '/push-worker.js';
// Kept per person: a second member on the same browser has not turned push on for themselves.
const idKey = (userId: string) => `dakly-push-subscription-id:${userId}`;

const isSupported = () =>
  typeof navigator !== 'undefined' &&
  'serviceWorker' in navigator &&
  typeof window !== 'undefined' &&
  'PushManager' in window;

function readStoredId(userId: string) {
  try {
    return localStorage.getItem(idKey(userId));
  } catch {
    return null;
  }
}
function storeId(userId: string, id: string | null) {
  try {
    if (id) localStorage.setItem(idKey(userId), id);
    else localStorage.removeItem(idKey(userId));
  } catch {
    // Without storage the server still drops this device when the browser reports it gone.
  }
}

function keyBytes(base64Url: string) {
  const padded = base64Url
    .replace(/-/g, '+')
    .replace(/_/g, '/')
    .padEnd(Math.ceil(base64Url.length / 4) * 4, '=');
  return Uint8Array.from(atob(padded), (character) => character.charCodeAt(0));
}

// A browser subscription this person has not saved belongs to whoever turned it on.
async function currentState(userId: string): Promise<BrowserPushState> {
  if (!isSupported()) return 'unsupported';
  if (Notification.permission === 'denied') return 'blocked';
  try {
    const registration = await navigator.serviceWorker.getRegistration(workerPath);
    const subscription = await registration?.pushManager.getSubscription();
    return subscription && readStoredId(userId) ? 'on' : 'off';
  } catch {
    return 'off';
  }
}

export function useBrowserPush() {
  const { request } = useStoreRequest();
  const userId = useSessionContext().data?.user.id;
  const [state, setState] = useState<BrowserPushState>('checking');
  const [error, setError] = useState<string>();

  useEffect(() => {
    if (userId) void currentState(userId).then(setState);
  }, [userId]);

  const turnOn = useCallback(async () => {
    setError(undefined);
    if (!userId) return;
    try {
      const { publicKey } = await request<PushPublicKeyResponse>('/push-subscriptions/public-key');
      if (!publicKey) return setError('Push is not set up for Dakly yet.');
      if ((await Notification.requestPermission()) !== 'granted') return setState('blocked');
      const registration = await navigator.serviceWorker.register(workerPath);
      await navigator.serviceWorker.ready;
      const subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: keyBytes(publicKey),
      });
      const { endpoint, keys } = subscription.toJSON() as {
        endpoint: string;
        keys: { p256dh: string; auth: string };
      };
      const saved = await request<PushSubscriptionResponse>('/push-subscriptions', {
        method: 'POST',
        body: { endpoint, keys, userAgent: navigator.userAgent.slice(0, 512) },
      });
      storeId(userId, saved.id);
      setState('on');
    } catch {
      setError('Could not turn on push here. Try again.');
    }
  }, [request, userId]);

  const turnOff = useCallback(async () => {
    setError(undefined);
    if (!userId) return;
    try {
      const registration = await navigator.serviceWorker.getRegistration(workerPath);
      const subscription = await registration?.pushManager.getSubscription();
      const id = readStoredId(userId);
      if (id)
        await request<void>(`/push-subscriptions/${id}`, { method: 'DELETE' }).catch(
          () => undefined,
        );
      await subscription?.unsubscribe();
      storeId(userId, null);
      setState('off');
    } catch {
      setError('Could not turn off push here. Try again.');
    }
  }, [request, userId]);

  return { state, error, turnOn, turnOff };
}
