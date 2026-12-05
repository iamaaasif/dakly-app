// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import type { PostResponse } from '@dakly/contracts/social';

import { CreatePostScreen } from './create-post-screen';
import { sessionContextKey } from '@/lib/session-context';

const push = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ push }) }));

const pageId = '11111111-1111-4111-8111-111111111111';
const draft: PostResponse = {
  id: '33333333-3333-4333-8333-333333333333',
  kind: 'post',
  caption: 'Navy or maroon?',
  mediaFileIds: [],
  photos: [],
  linkUrl: null,
  firstComment: null,
  isAiWritten: false,
  brief: null,
  createdByUserId: 'user-1',
  approvedByUserId: null,
  approvedAt: null,
  createdAt: '2026-11-01T10:00:00.000Z',
  updatedAt: '2026-11-01T10:00:00.000Z',
  targets: [
    {
      id: 'target',
      channelConnectionId: pageId,
      captionOverride: null,
      status: 'draft',
      scheduledFor: null,
      publishedAt: null,
      externalPostId: null,
      permalink: null,
      errorCode: null,
      errorMessage: null,
      reach: null,
      reactions: null,
      comments: null,
      linkTaps: null,
    },
  ],
};
const account = {
  id: pageId,
  kind: 'facebook_page',
  displayName: 'Urban Trend',
  externalAccountId: '1001',
  status: 'active',
  tokenExpiresAt: null,
  connectedAt: '2026-11-01T06:00:00.000Z',
  disconnectedAt: null,
  isAiLive: false,
};
const instagramId = '22222222-2222-4222-8222-222222222222';
const instagram = {
  ...account,
  id: instagramId,
  kind: 'instagram',
  displayName: 'urbantrend.bd',
  externalAccountId: '2002',
};
const requests: { method: string; url: string; body?: unknown }[] = [];

function show(accounts: unknown[] = [account]) {
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    const headers = { 'x-session-context': 'verified' };
    const body = init.body ? JSON.parse(init.body as string) : undefined;
    requests.push({ method: init.method ?? 'GET', url, body });
    if (url.includes('/channel-connections'))
      return Response.json({ items: accounts, nextCursor: null }, { headers });
    if (url.includes('/queue-slots'))
      return Response.json(
        {
          channelConnectionId: pageId,
          slots: [{ weekday: 6, time: '20:30' }],
          timeZone: 'Asia/Dhaka',
          nextOpenTimes: ['2099-11-07T14:30:00.000Z'],
        },
        { headers },
      );
    if (url.includes('/content-pieces/generate'))
      return Response.json({ options: ['Winter kurtis, 15% off'], aiRunId: 'run' }, { headers });
    return Response.json(draft, { headers });
  });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(sessionContextKey, {
    contextTag: 'verified',
    currentStore: { canViewSocial: true, canEditSocial: true },
  });
  render(
    <QueryClientProvider client={client}>
      <CreatePostScreen pieceId={null} />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  requests.length = 0;
  push.mockClear();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

async function openContent(user: ReturnType<typeof userEvent.setup>) {
  await screen.findByRole('heading', { name: 'What kind of post?' });
  await user.click(screen.getByRole('button', { name: /Write my Post/ }));
}

it('saves what step 1 asked as the draft brief', async () => {
  const user = userEvent.setup();
  show();
  await screen.findByRole('heading', { name: 'What kind of post?' });
  await user.click(screen.getByRole('button', { name: '25%' }));
  await user.click(screen.getByRole('radio', { name: 'Banglish' }));
  await user.type(screen.getByLabelText('Short description'), 'Offer ends Friday');
  await user.click(screen.getByRole('button', { name: 'Save draft' }));
  await vi.waitFor(() => expect(push).toHaveBeenCalled());
  const patch = requests.find(({ method, url }) => method === 'POST' && url.endsWith('/posts'));
  expect(patch?.body).toMatchObject({
    brief: {
      postType: 'winter_sale',
      discountPercent: 25,
      productId: null,
      language: 'banglish',
      description: 'Offer ends Friday',
    },
  });
});

it('drops the discount when the type is not a sale and brings a chip back for a sale', async () => {
  // Radix Select expects pointer capture and scrolling APIs that jsdom lacks.
  Element.prototype.hasPointerCapture = () => false;
  Element.prototype.scrollIntoView = () => undefined;
  const user = userEvent.setup();
  show();
  await screen.findByRole('heading', { name: 'What kind of post?' });
  await user.click(screen.getByRole('combobox', { name: 'Post type' }));
  await user.click(await screen.findByRole('option', { name: 'New Arrival' }));
  expect(screen.queryByRole('button', { name: '15%' })).toBeNull();
  await user.click(screen.getByRole('combobox', { name: 'Post type' }));
  await user.click(await screen.findByRole('option', { name: 'Flash Sale' }));
  expect(screen.getByRole('button', { name: '15%' }).getAttribute('aria-pressed')).toBe('true');
  await user.click(screen.getByRole('combobox', { name: 'Post type' }));
  await user.click(await screen.findByRole('option', { name: 'New Arrival' }));
  await user.click(screen.getByRole('button', { name: 'Save draft' }));
  await vi.waitFor(() => expect(push).toHaveBeenCalled());
  const saved = requests.find(({ method, url }) => method === 'POST' && url.endsWith('/posts'));
  expect(saved?.body).toMatchObject({ brief: { postType: 'new_arrival', discountPercent: null } });
});

it('schedules at the chosen time and says when it will go out', async () => {
  const user = userEvent.setup();
  show();
  await openContent(user);
  await user.click(await screen.findByRole('button', { name: /Continue to Picture/ }));
  await user.click(screen.getByRole('button', { name: /Continue to Publish/ }));
  await user.click(await screen.findByRole('radio', { name: /Choose a time/ }));
  expect(await screen.findByText('Sat, Nov 7 at 8:30 pm')).toBeTruthy();
  await user.type(screen.getByLabelText('Schedule date'), '2099-11-07');
  await user.type(screen.getByLabelText('Schedule time'), '20:30');
  await user.click(screen.getByRole('button', { name: 'Schedule post' }));
  expect(await screen.findByRole('heading', { name: 'Your post is scheduled' })).toBeTruthy();
  expect(screen.getByText(/Sat, Nov 7 at 8:30 pm/)).toBeTruthy();
  const schedule = requests.find(({ url }) => url.endsWith('/schedule'));
  expect(schedule?.body).toEqual({ scheduledFor: new Date('2099-11-07T20:30:00+06:00').toJSON() });
});

it('posts now to the chosen Page and says it is on its way', async () => {
  const user = userEvent.setup();
  show();
  await openContent(user);
  await user.click(await screen.findByRole('button', { name: /Continue to Picture/ }));
  await user.click(screen.getByRole('button', { name: /Continue to Publish/ }));
  await user.click(await screen.findByRole('button', { name: 'Post now' }));
  expect(await screen.findByRole('heading', { name: 'Your post is on its way' })).toBeTruthy();
  expect(
    screen.getByText(
      'It goes out on Urban Trend within a minute. You can check it in the calendar.',
    ),
  ).toBeTruthy();
});

async function openPublish(user: ReturnType<typeof userEvent.setup>) {
  await openContent(user);
  await user.click(await screen.findByRole('button', { name: /Continue to Picture/ }));
  await user.click(screen.getByRole('button', { name: /Continue to Publish/ }));
}

it('offers Instagram, shows its preview and asks for a picture before posting', async () => {
  const user = userEvent.setup();
  show([account, instagram]);
  await openPublish(user);
  expect(screen.queryByLabelText('Instagram first comment Optional')).toBeNull();
  await user.click(await screen.findByRole('checkbox', { name: 'Post to urbantrend.bd' }));
  await user.type(screen.getByLabelText(/Instagram first comment/), 'Order in DM');
  expect(screen.getByRole('article', { name: 'Instagram preview' })).toBeTruthy();
  await user.click(screen.getByRole('button', { name: 'Post now' }));
  expect(await screen.findByText(/Instagram needs a picture/)).toBeTruthy();
  expect(requests.some(({ url }) => url.endsWith('/posts'))).toBe(false);
});
