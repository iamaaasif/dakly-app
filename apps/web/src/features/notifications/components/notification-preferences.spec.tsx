// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';

import { ToastProvider } from '@dakly/ui/toast';

import { NotificationPreferencesPanel } from './notification-preferences';
import { sessionContextKey } from '@/lib/session-context';

const headers = { 'x-session-context': 'verified' };
const stored = {
  fixNowAlertAfterMinutes: 120,
  fixNowAlertChannels: ['push', 'sms'],
  digest: 'daily',
};
const puts: unknown[] = [];

function show() {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  vi.stubGlobal('fetch', async (_url: string, init: RequestInit = {}) => {
    if (init.method === 'PUT') puts.push(JSON.parse(init.body as string));
    return Response.json(puts.at(-1) ?? stored, { headers });
  });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(sessionContextKey, {
    contextTag: 'verified',
    user: { id: 'user-1', name: 'করিম' },
    currentStore: {},
  });
  render(
    <QueryClientProvider client={client}>
      <ToastProvider>
        <NotificationPreferencesPanel />
      </ToastProvider>
    </QueryClientProvider>,
  );
}

afterEach(() => {
  cleanup();
  puts.length = 0;
  vi.unstubAllGlobals();
});

it('shows the saved choices and sends the changed ones', async () => {
  show();
  const minutes = await screen.findByLabelText(/not opened after/i);
  expect((minutes as HTMLInputElement).value).toBe('120');
  await userEvent.clear(minutes);
  await userEvent.type(minutes, '30');
  expect(screen.queryByRole('checkbox', { name: 'SMS' })).toBeNull();
  await userEvent.click(screen.getByRole('radio', { name: 'Every week' }));
  await userEvent.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() =>
    expect(puts).toEqual([
      { fixNowAlertAfterMinutes: 30, fixNowAlertChannels: ['push', 'sms'], digest: 'weekly' },
    ]),
  );
});

it('refuses an alert time under 15 minutes without sending', async () => {
  show();
  const minutes = await screen.findByLabelText(/not opened after/i);
  await userEvent.clear(minutes);
  await userEvent.type(minutes, '5');
  await userEvent.click(screen.getByRole('button', { name: 'Save' }));
  expect(await screen.findByRole('alert')).toBeDefined();
  expect(puts).toEqual([]);
});

it('says so when the browser cannot show push alerts', async () => {
  show();
  expect(await screen.findByText('This browser cannot show push alerts.')).toBeDefined();
  expect(screen.queryByRole('button', { name: 'Turn on push here' })).toBeNull();
});
