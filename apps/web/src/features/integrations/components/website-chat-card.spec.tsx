// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { websiteWidgetDefaults } from '@dakly/contracts/website-channel';

import { WebsiteChatCard } from './website-chat-card';
import { sessionContextKey } from '@/lib/session-context';

const settings = {
  allowedDomains: ['shop.com'],
  widget: websiteWidgetDefaults,
};
const sent: { method: string; url: string; body?: unknown }[] = [];

function show(channel: unknown) {
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    const method = init.method ?? 'GET';
    sent.push({ method, url, body: init.body ? JSON.parse(String(init.body)) : undefined });
    const body =
      method === 'POST'
        ? {
            ...settings,
            channelConnectionId: 'c1',
            isAiLive: false,
            siteKeyHint: 'abcd',
            widgetSeenAt: null,
            createdAt: '2026-11-29T06:00:00.000Z',
            siteKey: 'dk_site_' + 'a'.repeat(32),
          }
        : { channel };
    return Response.json(body, { headers: { 'x-session-context': 'verified' } });
  });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(sessionContextKey, {
    contextTag: 'verified',
    currentStore: { canViewStoreSettings: true, canEditStoreSettings: true },
  });
  render(
    <QueryClientProvider client={client}>
      <WebsiteChatCard canEdit />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  sent.length = 0;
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

it('adds the chat to a website and shows the code once', async () => {
  show(null);
  await userEvent.click(await screen.findByRole('button', { name: 'Add to your website' }));
  await userEvent.type(screen.getByLabelText('Websites'), 'shop.com');
  await userEvent.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(screen.getByText(/data-site-key="dk_site_a+"/)).toBeTruthy());
  const post = sent.find((item) => item.method === 'POST');
  expect(post?.body).toMatchObject({ allowedDomains: ['shop.com'] });
});

it('shows the domains and the key hint for a shop that has it, with no code', async () => {
  show({
    ...settings,
    channelConnectionId: 'c1',
    isAiLive: false,
    siteKeyHint: 'abcd',
    widgetSeenAt: null,
    createdAt: '2026-11-29T06:00:00.000Z',
  });
  expect(await screen.findByText('Key ending in abcd')).toBeTruthy();
  expect(screen.getByText('shop.com')).toBeTruthy();
  expect(screen.queryByText(/data-site-key/)).toBeNull();
  expect(screen.getByRole('button', { name: 'Make a new key' })).toBeTruthy();
});

it('asks before making a new key, and shows the new code once it is made', async () => {
  show({
    ...settings,
    channelConnectionId: 'c1',
    isAiLive: false,
    siteKeyHint: 'abcd',
    widgetSeenAt: null,
    createdAt: '2026-11-29T06:00:00.000Z',
  });
  await userEvent.click(await screen.findByRole('button', { name: 'Make a new key' }));
  expect(screen.getByText(/stops working at once/)).toBeTruthy();
  expect(sent.some((item) => item.method === 'POST')).toBe(false);
  await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(sent.some((item) => item.method === 'POST')).toBe(false);

  await userEvent.click(screen.getByRole('button', { name: 'Make a new key' }));
  const dialog = screen.getByRole('dialog');
  await userEvent.click(within(dialog).getByRole('button', { name: 'Make a new key' }));
  await waitFor(() => expect(screen.getByText(/data-site-key="dk_site_a+"/)).toBeTruthy());
  expect(sent.find((item) => item.method === 'POST')?.url).toMatch(/rotate-key$/);
});

it('says the chat is not installed until a page has loaded it, then when it last loaded', async () => {
  const channel = {
    ...settings,
    channelConnectionId: 'c1',
    isAiLive: false,
    siteKeyHint: 'abcd',
    widgetSeenAt: null,
    createdAt: '2026-11-29T06:00:00.000Z',
  };
  show(channel);
  expect(await screen.findByText(/Not installed yet/)).toBeTruthy();
  cleanup();
  show({ ...channel, widgetSeenAt: new Date().toISOString() });
  expect(await screen.findByText(/Installed\. Last loaded on your website: Just now/)).toBeTruthy();
});

it('saves the first message for a page and shows it again when editing', async () => {
  show({
    ...settings,
    channelConnectionId: 'c1',
    isAiLive: false,
    siteKeyHint: 'abcd',
    createdAt: '2026-11-29T06:00:00.000Z',
  });
  await userEvent.click(await screen.findByRole('button', { name: 'Edit' }));
  await userEvent.type(
    screen.getByLabelText(/First message by page/),
    '/shoes Looking for shoes?{enter}/shop/* Ask us anything',
  );
  await userEvent.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(sent.some((item) => item.method === 'PATCH')).toBe(true));
  const patch = sent.find((item) => item.method === 'PATCH');
  expect(patch?.body).toMatchObject({
    widget: {
      pageGreetings: [
        { path: '/shoes', greeting: 'Looking for shoes?' },
        { path: '/shop/*', greeting: 'Ask us anything' },
      ],
    },
  });
});

it('refuses a page without a leading slash and keeps the dialog open', async () => {
  show({
    ...settings,
    channelConnectionId: 'c1',
    isAiLive: false,
    siteKeyHint: 'abcd',
    createdAt: '2026-11-29T06:00:00.000Z',
  });
  await userEvent.click(await screen.findByRole('button', { name: 'Edit' }));
  await userEvent.type(screen.getByLabelText(/First message by page/), 'shoes Hello');
  await userEvent.click(screen.getByRole('button', { name: 'Save' }));
  expect(await screen.findByText(/Start with \//)).toBeTruthy();
  expect(sent.some((item) => item.method === 'PATCH')).toBe(false);
});
