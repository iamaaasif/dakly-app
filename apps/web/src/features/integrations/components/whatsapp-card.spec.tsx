// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import type { ChannelConnection } from '@dakly/contracts/channels';

import type * as FacebookSdk from './facebook-sdk';
import { WhatsAppCard } from './whatsapp-card';
import { sessionContextKey } from '@/lib/session-context';

const sdk = vi.hoisted(() => ({
  code: undefined as ((code: string | undefined) => void) | undefined,
  keepBusinessApp: undefined as boolean | undefined,
}));
vi.mock('./facebook-sdk', async (importOriginal) => ({
  ...(await importOriginal<typeof FacebookSdk>()),
  loadFacebookSdk: async () => ({}),
  openSignup: (
    _sdk: unknown,
    options: { configId: string; keepBusinessApp: boolean },
    onCode: (code: string | undefined) => void,
  ) => {
    sdk.keepBusinessApp = options.keepBusinessApp;
    sdk.code = onCode;
  },
}));

const number = (overrides: Partial<ChannelConnection> = {}): ChannelConnection => ({
  id: '33333333-3333-4333-8333-333333333333',
  kind: 'whatsapp',
  displayName: 'Urban Trend',
  externalAccountId: '2002001',
  status: 'active',
  tokenExpiresAt: null,
  isAiLive: false,
  followerCount: null,
  connectedAt: '2026-11-01T06:00:00.000Z',
  disconnectedAt: null,
  whatsapp: {
    displayPhoneNumber: '+880 1712-345678',
    qualityRating: 'GREEN',
    messagingTier: 'TIER_1K',
  },
  ...overrides,
});

const requests: { method: string; url: string; body?: string }[] = [];
function show(
  connections: ChannelConnection[],
  canEdit = true,
  variant: 'integration' | 'settings' = 'integration',
) {
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    requests.push({ method: init.method ?? 'GET', url, body: init.body as string | undefined });
    const body = url.endsWith('/configuration')
      ? { appId: '123', configId: '456' }
      : { id: '33333333-3333-4333-8333-333333333333' };
    return Response.json(body, {
      status: init.method === 'POST' ? 201 : 200,
      headers: { 'x-session-context': 'verified' },
    });
  });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(sessionContextKey, { contextTag: 'verified', currentStore: {} });
  const onNotice = vi.fn();
  render(
    <QueryClientProvider client={client}>
      <WhatsAppCard
        connections={connections}
        canEdit={canEdit}
        onNotice={onNotice}
        variant={variant}
      />
    </QueryClientProvider>,
  );
  return { onNotice };
}

beforeEach(() => {
  requests.length = 0;
  sdk.code = undefined;
  HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) {
    this.removeAttribute('open');
  };
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it('shows the connected number with its quality and daily limit', () => {
  show([number()]);
  const card = screen.getByRole('region', { name: 'WhatsApp' });
  expect(within(card).getByText('Urban Trend')).toBeTruthy();
  expect(within(card).getByText('Connected')).toBeTruthy();
  expect(within(card).getByText('Quality: high')).toBeTruthy();
  expect(within(card).getByText('+880 1712-345678 · Verified by Meta')).toBeTruthy();
  expect(within(card).getByText('1,000 customers')).toBeTruthy();
  expect(within(card).getByRole('button', { name: 'Add WhatsApp number' })).toBeTruthy();
});

it('asks to reconnect a number Meta no longer accepts and hides buttons from members who cannot edit', () => {
  show([number({ status: 'needs_reconnect' })]);
  expect(screen.getByRole('button', { name: 'Reconnect' })).toBeTruthy();
  cleanup();
  show([number()], false);
  expect(screen.queryByRole('button')).toBeNull();
});

it('warns when Meta supplies an expiry within seven days and lets an editor reconnect', () => {
  const tokenExpiresAt = new Date(Date.now() + 6 * 24 * 60 * 60 * 1000).toISOString();
  show([number({ tokenExpiresAt })]);
  expect(screen.getByText(/WhatsApp access ends/)).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Reconnect' })).toBeTruthy();
  cleanup();
  show([number({ tokenExpiresAt })], false);
  expect(screen.getByText(/WhatsApp access ends/)).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Reconnect' })).toBeNull();
});

it('keeps the reconnect action available when the known expiry has passed', () => {
  const tokenExpiresAt = new Date(Date.now() - 60_000).toISOString();
  show([number({ tokenExpiresAt })]);
  expect(screen.getByText('Needs reconnect')).toBeTruthy();
  expect(screen.getByText(/WhatsApp access expired/)).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Reconnect' })).toBeTruthy();
});

it('lets the shop choose between a new number and its WhatsApp Business app number', async () => {
  const user = userEvent.setup();
  show([]);
  await user.click(screen.getByRole('button', { name: 'Connect WhatsApp' }));
  const dialog = await screen.findByRole('dialog', { name: 'Connect WhatsApp' });
  expect(within(dialog).getByText(/stops working in the WhatsApp Business app/)).toBeTruthy();
  expect(
    (within(dialog).getByRole('radio', { name: /A new number for Dakly/ }) as HTMLInputElement)
      .checked,
  ).toBe(true);
  await user.click(within(dialog).getByRole('radio', { name: /My WhatsApp Business app number/ }));
  expect(within(dialog).getByText(/Your phone with the latest WhatsApp Business app/)).toBeTruthy();
});

it('opens the pop-up in coexistence mode and connects the number the app keeps', async () => {
  const user = userEvent.setup();
  const { onNotice } = show([]);
  await user.click(screen.getByRole('button', { name: 'Connect WhatsApp' }));
  await user.click(await screen.findByRole('radio', { name: /My WhatsApp Business app number/ }));
  const button = screen.getByRole('button', { name: /Continue with Facebook/ });
  await waitFor(() => expect((button as HTMLButtonElement).disabled).toBe(false));
  await user.click(button);
  expect(sdk.keepBusinessApp).toBe(true);

  act(() => {
    window.dispatchEvent(
      new MessageEvent('message', {
        origin: 'https://www.facebook.com',
        data: JSON.stringify({
          type: 'WA_EMBEDDED_SIGNUP',
          event: 'FINISH_WHATSAPP_BUSINESS_APP_ONBOARD',
          data: { phone_number_id: '2002001', waba_id: '2001001' },
        }),
      }),
    );
  });
  act(() => sdk.code?.('popup-code'));
  await waitFor(() => expect(onNotice).toHaveBeenCalledWith('WhatsApp number connected.'));
  const post = requests.find(({ method }) => method === 'POST');
  expect(JSON.parse(post!.body!)).toMatchObject({ coexistence: true });
});

it('connects the number once Meta reports the account and hands over the code', async () => {
  const user = userEvent.setup();
  const { onNotice } = show([]);
  await user.click(screen.getByRole('button', { name: 'Connect WhatsApp' }));
  const button = await screen.findByRole('button', { name: /Continue with Facebook/ });
  await waitFor(() => expect((button as HTMLButtonElement).disabled).toBe(false));
  await user.click(button);
  expect(sdk.keepBusinessApp).toBe(false);
  await screen.findByRole('dialog', { name: 'Waiting for Facebook…' });

  act(() => {
    window.dispatchEvent(
      new MessageEvent('message', {
        origin: 'https://www.facebook.com',
        data: JSON.stringify({
          type: 'WA_EMBEDDED_SIGNUP',
          event: 'FINISH',
          data: { phone_number_id: '2002001', waba_id: '2001001' },
        }),
      }),
    );
  });
  expect(requests.some(({ method }) => method === 'POST')).toBe(false);
  act(() => sdk.code?.('popup-code'));

  await waitFor(() => expect(onNotice).toHaveBeenCalledWith('WhatsApp number connected.'));
  const post = requests.find(({ method }) => method === 'POST');
  expect(JSON.parse(post!.body!)).toEqual({
    code: 'popup-code',
    wabaId: '2001001',
    phoneNumberId: '2002001',
    coexistence: false,
  });
});

it('ignores messages that do not come from Facebook and goes back when the pop-up is cancelled', async () => {
  const user = userEvent.setup();
  show([]);
  await user.click(screen.getByRole('button', { name: 'Connect WhatsApp' }));
  const button = await screen.findByRole('button', { name: /Continue with Facebook/ });
  await waitFor(() => expect((button as HTMLButtonElement).disabled).toBe(false));
  await user.click(button);

  act(() => {
    window.dispatchEvent(
      new MessageEvent('message', {
        origin: 'https://evil.example.test',
        data: JSON.stringify({
          type: 'WA_EMBEDDED_SIGNUP',
          event: 'FINISH',
          data: { phone_number_id: '1', waba_id: '2' },
        }),
      }),
    );
  });
  expect(screen.getByRole('dialog', { name: 'Waiting for Facebook…' })).toBeTruthy();

  act(() => sdk.code?.(undefined));
  expect((await screen.findByRole('alert')).textContent).toBe(
    'WhatsApp setup was not finished. Try again.',
  );
});

it('is titled as the design names it on the Store settings tab', () => {
  show([number()], true, 'settings');
  const card = screen.getByRole('region', { name: 'WhatsApp Business number' });
  expect(within(card).getByRole('heading', { name: 'WhatsApp Business number' })).toBeTruthy();
  expect(within(card).getByText('+880 1712-345678 · Verified by Meta')).toBeTruthy();
});
