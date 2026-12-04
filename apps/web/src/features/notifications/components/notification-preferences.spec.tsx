// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';

import type { WhatsAppDigestSettings } from '@dakly/contracts/notifications';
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
const digestPuts: unknown[] = [];

function show(digest?: WhatsAppDigestSettings) {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  vi.stubGlobal('fetch', async (url: string, init: RequestInit = {}) => {
    if (url.endsWith('/notifications/whatsapp-digest') && digest) {
      if (init.method === 'PUT') {
        const body = JSON.parse(init.body as string) as { enabled: boolean; phone?: string };
        digestPuts.push(body);
        if (body.enabled && body.phone !== '01712345678')
          return Response.json(
            {
              error: { code: 'WHATSAPP_DIGEST_VERIFIED_PHONE_REQUIRED', message: 'Invalid phone' },
            },
            { status: 409, headers },
          );
        digest = { ...digest, enabled: body.enabled };
      }
      return Response.json(digest, { headers });
    }
    if (init.method === 'PUT') puts.push(JSON.parse(init.body as string));
    return Response.json(puts.at(-1) ?? stored, { headers });
  });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(sessionContextKey, {
    contextTag: 'verified',
    user: { id: 'user-1', name: 'করিম' },
    currentStore: { canTransferOwnership: Boolean(digest) },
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
  digestPuts.length = 0;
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

it('lets the owner explicitly opt in and out without changing digest cadence or alerts', async () => {
  show({ enabled: false, maskedPhone: '01712-XXX678', availability: 'available' });
  expect(await screen.findByText(/01712-XXX678/)).toBeDefined();
  const phone = screen.getByRole('textbox', { name: 'Confirm your verified mobile number' });
  await userEvent.type(phone, '1712345678');
  await userEvent.click(screen.getByRole('button', { name: 'Turn on WhatsApp digest' }));
  await userEvent.click(await screen.findByRole('button', { name: 'Turn off WhatsApp digest' }));
  await screen.findByRole('button', { name: 'Turn on WhatsApp digest' });
  expect(digestPuts).toEqual([{ enabled: true, phone: '01712345678' }, { enabled: false }]);
  expect(puts).toEqual([]);
});

it('shows that phone verification is unavailable without offering opt-in', async () => {
  show({ enabled: false, maskedPhone: null, availability: 'unverified_phone' });
  expect(await screen.findByText(/Phone verification is unavailable right now/)).toBeDefined();
  expect(screen.queryByRole('button', { name: 'Turn on WhatsApp digest' })).toBeNull();
});

it('lets an opted-in owner turn off delivery after configuration is removed', async () => {
  show({ enabled: true, maskedPhone: '01712-XXX678', availability: 'unconfigured' });
  await userEvent.click(await screen.findByRole('button', { name: 'Turn off WhatsApp digest' }));
  await waitFor(() => expect(digestPuts).toEqual([{ enabled: false }]));
  expect(screen.queryByRole('button', { name: 'Turn on WhatsApp digest' })).toBeNull();
});

it('shows a mismatched verified number as a field error', async () => {
  show({ enabled: false, maskedPhone: '01712-XXX678', availability: 'available' });
  const phone = await screen.findByRole('textbox', { name: 'Confirm your verified mobile number' });
  await userEvent.type(phone, '01812345678');
  await userEvent.click(screen.getByRole('button', { name: 'Turn on WhatsApp digest' }));
  expect((await screen.findByRole('alert')).textContent).toBe(
    'Enter the mobile number verified on your account.',
  );
  expect(phone.getAttribute('aria-invalid')).toBe('true');
});
