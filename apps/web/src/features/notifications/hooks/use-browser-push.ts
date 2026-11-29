'use client';
import { useCallback, useEffect, useState } from 'react';

import type {
  PushPublicKeyResponse,
  PushSubscriptionResponse,
} from '@dakly/contracts/notifications';

import { useStoreRequest } from '@/lib/store-request';

export type BrowserPushState = 'checking' | 'unsupported' | 'blocked' | 'off' | 'on';

const workerPath = '/push-worker.js';
const idKey = 'dakly-push-subscription-id';

const isSupported = () =>
  typeof navigator !== 'undefined' &&
  'serviceWorker' in navigator &&
  typeof window !== 'undefined' &&
  'PushManager' in window;

function readStoredId() {
  try {
    return localStorage.getItem(idKey);
  } catch {
    return null;
  }
}
function storeId(id: string | null) {
  try {
    if (id) localStorage.setItem(idKey, id);
    else localStorage.removeItem(idKey);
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

export function useBrowserPush() {
  const { request } = useStoreRequest();
  const [state, setState] = useState<BrowserPushState>('checking');
  const [error, setError] = useState<string>();

  useEffect(() => {
    if (!isSupported()) return setState('unsupported');
    if (Notification.permission === 'denied') return setState('blocked');
    void navigator.serviceWorker
      .getRegistration(workerPath)
      .then((registration) => registration?.pushManager.getSubscription())
      .then((subscription) => setState(subscription ? 'on' : 'off'))
      .catch(() => setState('off'));
  }, []);

  const turnOn = useCallback(async () => {
    setError(undefined);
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
      storeId(saved.id);
      setState('on');
    } catch {
      setError('Could not turn on push here. Try again.');
    }
  }, [request]);

  const turnOff = useCallback(async () => {
    setError(undefined);
    try {
      const registration = await navigator.serviceWorker.getRegistration(workerPath);
      const subscription = await registration?.pushManager.getSubscription();
      const id = readStoredId();
      if (id)
        await request<void>(`/push-subscriptions/${id}`, { method: 'DELETE' }).catch(
          () => undefined,
        );
      await subscription?.unsubscribe();
      storeId(null);
      setState('off');
    } catch {
      setError('Could not turn off push here. Try again.');
    }
  }, [request]);

  return { state, error, turnOn, turnOff };
}
