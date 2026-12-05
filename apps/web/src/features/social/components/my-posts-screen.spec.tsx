// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import type { ChannelConnection } from '@dakly/contracts/channels';
import type { PostResponse } from '@dakly/contracts/social';

import { MyPostsScreen } from './my-posts-screen';
import { sessionContextKey } from '@/lib/session-context';

const replace = vi.fn();
const push = vi.fn();
let query = 'view=list&date=2026-11-06';
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push, replace }),
  usePathname: () => '/social/posts',
  useSearchParams: () => new URLSearchParams(query),
}));

const connection = (overrides: Partial<ChannelConnection>): ChannelConnection => ({
  id: '11111111-1111-4111-8111-111111111111',
  kind: 'facebook_page',
  displayName: 'Urban Trend',
  externalAccountId: '1001',
  status: 'active',
  tokenExpiresAt: null,
  connectedAt: '2026-11-01T06:00:00.000Z',
  disconnectedAt: null,
  isAiLive: false,
  followerCount: null,
  ...overrides,
});
const page = connection({});
const instagram = connection({
  id: '22222222-2222-4222-8222-222222222222',
  kind: 'instagram',
  displayName: '@urbantrend.bd',
  status: 'needs_reconnect',
  tokenExpiresAt: '2026-11-05T06:00:00.000Z',
});

type Target = PostResponse['targets'][number];

const post = (id: string, caption: string, target: Partial<Target>): PostResponse => ({
  id,
  kind: 'post',
  caption,
  mediaFileIds: ['photo'],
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
      id: `${id}-t`,
      channelConnectionId: page.id,
      captionOverride: null,
      status: 'scheduled',
      scheduledFor: '2026-11-07T06:30:00.000Z',
      publishedAt: null,
      externalPostId: null,
      permalink: null,
      errorCode: null,
      errorMessage: null,
      reach: null,
      reactions: null,
      comments: null,
      linkTaps: null,
      ...target,
    },
  ],
});

const requests: { method: string; url: string; body?: string }[] = [];
const draftKeys: (string | null)[] = [];

const listFor = (url: string, posts: PostResponse[], drafts: PostResponse[]) =>
  url.includes('drafts=mine') ? drafts : posts;

function show(
  posts: PostResponse[],
  drafts: PostResponse[] = [],
  {
    items = [page, instagram],
    canEdit = true,
    created,
    loseFirstDraftResponse = false,
  }: {
    items?: ChannelConnection[];
    canEdit?: boolean;
    created?: PostResponse;
    loseFirstDraftResponse?: boolean;
  } = {},
) {
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    const headers = { 'x-session-context': 'verified' };
    if (init.method === 'POST') {
      requests.push({ method: 'POST', url, body: init.body as string });
      if (url === '/api/posts') {
        draftKeys.push(new Headers(init.headers).get('idempotency-key'));
        if (loseFirstDraftResponse && draftKeys.length === 1)
          throw new Error('The draft response was lost');
      }
      return Response.json(created ?? posts[0], { headers });
    }
    if (url.includes('/channel-connections'))
      return Response.json({ items, nextCursor: null }, { headers });
    return Response.json({ items: listFor(url, posts, drafts), nextCursor: null }, { headers });
  });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(sessionContextKey, {
    contextTag: 'verified',
    currentStore: {
      canViewSocial: true,
      canEditSocial: canEdit,
      canEditStoreSettings: true,
    },
  });
  render(
    <QueryClientProvider client={client}>
      <MyPostsScreen />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
  HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) {
    this.removeAttribute('open');
  };
});
afterEach(() => {
  requests.length = 0;
  draftKeys.length = 0;
  cleanup();
  vi.unstubAllGlobals();
  replace.mockClear();
  push.mockClear();
  query = 'view=list&date=2026-11-06';
});

it('reuses the failed target key after a lost draft response and closing and reopening details', async () => {
  const targetId = '36bc5cb6-41c0-4a13-8fed-ad55bbbf8f84';
  const source = post('failed', 'Winter sale', {
    id: targetId,
    status: 'failed',
    errorCode: 'POST_PROVIDER_REJECTED',
  });
  const draft = post('retry-draft', 'Winter sale', { status: 'draft' });
  show([source], [], { created: draft, loseFirstDraftResponse: true });
  const open = await screen.findByRole('button', { name: /Winter sale/ });
  await userEvent.click(open);
  let details = screen.getByRole('dialog', { name: /Post.*Failed/ });
  await userEvent.click(within(details).getByRole('button', { name: /Open retry draft/ }));
  await within(details).findByRole('alert');
  await userEvent.click(within(details).getByRole('button', { name: 'Close dialog' }));
  await userEvent.click(open);
  details = screen.getByRole('dialog', { name: /Post.*Failed/ });
  await userEvent.click(within(details).getByRole('button', { name: /Open retry draft/ }));

  await waitFor(() => expect(push).toHaveBeenCalledWith('/social/posts/retry-draft/edit'));
  expect(draftKeys).toEqual([targetId, targetId]);
});

it('keeps existing scheduled retry posts out of the draft editor', async () => {
  const source = post('failed', 'Winter sale', {
    status: 'failed',
    errorCode: 'POST_PROVIDER_REJECTED',
  });
  show([source], [], { created: post('retry', 'Winter sale', { status: 'scheduled' }) });
  await userEvent.click(await screen.findByRole('button', { name: /Winter sale/ }));
  const details = screen.getByRole('dialog', { name: /Post.*Failed/ });
  await userEvent.click(within(details).getByRole('button', { name: /Open retry draft/ }));
  await within(details).findByText('This retry is no longer a draft. Check it in My posts.');
  expect(push).not.toHaveBeenCalled();
});

it('counts upcoming and published posts and tells how many Instagram posts are blocked', async () => {
  show([
    post('a', 'Weekend sale', {}),
    post('b', 'Reel for Instagram', {
      channelConnectionId: instagram.id,
      scheduledFor: '2026-11-08T14:00:00.000Z',
    }),
    post('c', 'Mustard scarves', {
      status: 'published',
      publishedAt: '2026-11-02T14:00:00.000Z',
      reach: 1200,
    }),
  ]);
  expect(await screen.findByRole('tab', { name: /Calendar/ })).toHaveProperty(
    'textContent',
    'Calendar2',
  );
  expect(screen.getByRole('tab', { name: /Published/ }).textContent).toBe('Published1');
  const banner = screen.getByRole('region', { name: 'Reconnect @urbantrend.bd' });
  expect(within(banner).getByText(/1 scheduled Instagram post won’t publish/)).toBeTruthy();
});

it('lists the month by day with each post’s state, and filters by account in the URL', async () => {
  show([post('a', 'Weekend sale', {})]);
  const row = await screen.findByRole('button', { name: /Weekend sale/ });
  expect(row.textContent).toContain('Scheduled');
  expect(row.textContent).toContain('12:30 pm');
  await userEvent.click(screen.getByRole('button', { name: 'Next' }));
  expect(replace).toHaveBeenCalledWith(expect.stringContaining('date=2026-12-01'), {
    scroll: false,
  });
});

it('opens a private retry draft for just the selected failed destination', async () => {
  const activeInstagram = { ...instagram, status: 'active' } as const;
  const source = post('partial', 'Weekend sale', {
    status: 'published',
    publishedAt: '2026-11-07T06:35:00.000Z',
  });
  source.targets.push(
    ...post('failed-instagram', source.caption ?? '', {
      channelConnectionId: activeInstagram.id,
      captionOverride: 'Weekend sale on Instagram',
      status: 'failed',
      errorCode: 'POST_PROVIDER_REJECTED',
      errorMessage: 'Meta rejected the post',
    }).targets,
  );
  const draft = post('retry-draft', 'Weekend sale', { status: 'draft' });
  show([source], [], { items: [page, activeInstagram], created: draft });
  await userEvent.click(await screen.findByRole('button', { name: /Weekend sale/ }));
  const details = screen.getByRole('dialog', { name: /Post.*Failed/ });
  expect(within(details).getByText('Published')).toBeTruthy();
  expect(within(details).getByText('Meta rejected the post')).toBeTruthy();
  await userEvent.click(within(details).getByRole('button', { name: /Open retry draft/ }));

  await waitFor(() => expect(push).toHaveBeenCalledWith('/social/posts/retry-draft/edit'));
  expect(requests).toHaveLength(1);
  expect(requests[0]).toMatchObject({ method: 'POST', url: '/api/posts' });
  expect(JSON.parse(requests[0]?.body ?? '{}')).toMatchObject({
    caption: 'Weekend sale',
    targets: [
      {
        channelConnectionId: activeInstagram.id,
        captionOverride: 'Weekend sale on Instagram',
      },
    ],
  });
});

it.each([
  { canEdit: false, code: 'POST_PROVIDER_REJECTED', account: page },
  { canEdit: true, code: 'POST_PUBLISH_UNCONFIRMED', account: page },
  { canEdit: true, code: 'POST_TOKEN_EXPIRED', account: instagram },
])(
  'withholds recovery for $code without an editable confirmed failure',
  async ({ canEdit, code, account }) => {
    const source = post('failed', 'Winter sale', {
      channelConnectionId: account.id,
      status: 'failed',
      errorCode: code,
      errorMessage: 'Check the account before posting again',
    });
    show([source], [], { canEdit });
    await userEvent.click(await screen.findByRole('button', { name: /Winter sale/ }));
    const details = screen.getByRole('dialog', { name: /Post.*Failed/ });
    expect(within(details).getByText('Check the account before posting again')).toBeTruthy();
    expect(within(details).queryByRole('button', { name: /Open retry draft/ })).toBeNull();
    expect(requests).toHaveLength(0);
  },
);

it('shows results for a published post and a prompt when nothing is planned', async () => {
  query = 'tab=published';
  show([
    post('c', 'Mustard scarves', {
      status: 'published',
      publishedAt: '2026-11-02T14:00:00.000Z',
      reach: 1200,
      reactions: 80,
    }),
  ]);
  const table = await screen.findByRole('table', { name: 'Published posts' });
  expect(within(table).getByText('1,200')).toBeTruthy();
  // Comments, shares, link clicks and orders have no numbers yet.
  expect(within(table).getAllByText('—')).toHaveLength(4);
});

it('shows the empty state with Create Post when there are no posts or drafts', async () => {
  show([]);
  expect(await screen.findByText('No Social Post Created Yet')).toBeTruthy();
  for (const link of screen.getAllByRole('link', { name: 'Create Post' }))
    expect(link.getAttribute('href')).toBe('/social/posts/new');
  expect(screen.queryByRole('tab')).toBeNull();
});

it('moves a scheduled post to the day it is dropped on and keeps its time', async () => {
  query = 'view=month&date=2026-11-06';
  show([post('a', 'Weekend sale', {})]);
  await screen.findByRole('button', { name: /Weekend sale/ });
  const cell = screen.getByText('12', { selector: 'time' }).closest('[role="gridcell"]')!;

  fireEvent.drop(cell, { dataTransfer: { getData: () => 'a' } });

  expect(await screen.findByText(/Moved “Weekend sale” to Nov 12/)).toBeTruthy();
  expect(requests).toEqual([
    {
      method: 'POST',
      url: expect.stringContaining('/posts/a/reschedule'),
      body: JSON.stringify({ scheduledFor: '2026-11-12T12:30:00+06:00' }),
    },
  ]);
});

it('shows the reason when the server refuses the move', async () => {
  query = 'view=month&date=2026-11-06';
  show([post('a', 'Weekend sale', {})]);
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    const headers = { 'x-session-context': 'verified' };
    if (init.method === 'POST')
      return Response.json(
        {
          error: { code: 'POST_SLOT_TAKEN', message: 'An account already has a post at this time' },
        },
        { status: 409, headers },
      );
    if (url.includes('/channel-connections'))
      return Response.json({ items: [page, instagram], nextCursor: null }, { headers });
    return Response.json({ items: [post('a', 'Weekend sale', {})], nextCursor: null }, { headers });
  });
  await screen.findByRole('button', { name: /Weekend sale/ });
  const cell = screen.getByText('12', { selector: 'time' }).closest('[role="gridcell"]')!;

  fireEvent.drop(cell, { dataTransfer: { getData: () => 'a' } });

  expect((await screen.findByRole('alert')).textContent).toBe(
    'An account already has a post at this time',
  );
});

it('moves a post from the details dialog with a date and time, for people who can schedule', async () => {
  query = 'view=list&date=2026-11-06';
  show([post('a', 'Weekend sale', {})]);
  await userEvent.click(await screen.findByRole('button', { name: /Weekend sale/ }));
  const dialog = screen.getByRole('dialog');

  fireEvent.change(within(dialog).getByLabelText('Move to'), {
    target: { value: '2026-11-14T09:15' },
  });
  await userEvent.click(within(dialog).getByRole('button', { name: 'Move' }));

  expect(await screen.findByText(/Moved “Weekend sale” to Nov 14/)).toBeTruthy();
  expect(requests).toEqual([
    {
      method: 'POST',
      url: expect.stringContaining('/posts/a/reschedule'),
      body: JSON.stringify({ scheduledFor: '2026-11-14T09:15:00+06:00' }),
    },
  ]);
});

it('offers no move field for a published post', async () => {
  query = 'view=list&date=2026-11-06';
  show([
    post('c', 'Mustard scarves', { status: 'published', publishedAt: '2026-11-02T14:00:00.000Z' }),
  ]);
  await userEvent.click(await screen.findByRole('button', { name: /Mustard scarves/ }));

  expect(screen.queryByLabelText('Move to')).toBeNull();
});

it('shows the saved drafts on the Draft tab, with their count on the tab', async () => {
  query = 'tab=draft';
  show([], [post('d', 'Navy or maroon?', { status: 'draft' })]);
  expect(await screen.findByText('Navy or maroon?')).toBeTruthy();
  expect(screen.getByText('1 draft · only you can see these until you schedule them')).toBeTruthy();
  expect(screen.getByRole('tab', { name: /Drafts/ }).textContent).toBe('Drafts1');
  expect(
    screen.getByRole('link', { name: 'Edit draft: Navy or maroon?' }).getAttribute('href'),
  ).toBe('/social/posts/d/edit');
});

it('counts the published posts in the Published tab header', async () => {
  query = 'tab=published';
  show([
    post('c', 'Mustard scarves', { status: 'published', publishedAt: '2026-11-02T14:00:00.000Z' }),
  ]);
  const list = await screen.findByRole('region', { name: 'Published posts' });
  expect(within(list).getByText(/^Showing 1 of 1/)).toBeTruthy();
  expect(within(list).getByRole('combobox', { name: 'Filter by account' })).toBeTruthy();
});

it('shows recorded orders once per published post and marks unavailable counts', async () => {
  query = 'tab=published&columns=orders';
  const target = { status: 'published', publishedAt: '2026-11-02T14:00:00.000Z' } as const;
  show([
    { ...post('c', 'Mustard scarves', target), attributedOrders: 7 },
    post('d', 'Cotton scarves', target),
  ]);
  const table = await screen.findByRole('table', { name: 'Published posts' });
  expect(within(table).getByRole('columnheader', { name: 'Orders' })).toBeTruthy();
  expect(within(table).getByRole('row', { name: /Mustard scarves.*7/ })).toBeTruthy();
  expect(within(table).getByRole('row', { name: /Cotton scarves.*Unavailable/ })).toBeTruthy();
});

it('asks to connect a channel when none is connected', async () => {
  show([], [], { items: [] });
  expect(await screen.findByText('Connect your channel')).toBeTruthy();
  expect(screen.getByRole('link', { name: 'Connect with channel' }).getAttribute('href')).toBe(
    '/social',
  );
});

it('links a published post to where it was published', async () => {
  query = 'tab=published';
  show([
    post('c', 'Mustard scarves', {
      status: 'published',
      publishedAt: '2026-11-02T14:00:00.000Z',
      permalink: 'https://www.facebook.com/1001/posts/55',
    }),
  ]);
  await userEvent.click(await screen.findByRole('button', { name: 'Actions for Mustard scarves' }));
  const link = await screen.findByRole('menuitem', { name: /View on Facebook/ });
  expect(link.getAttribute('href')).toBe('https://www.facebook.com/1001/posts/55');
  expect(link.getAttribute('rel')).toBe('noopener noreferrer');
});

it('shows only the columns kept in the address', async () => {
  query = 'tab=published&columns=platform,reach';
  show([
    post('c', 'Mustard scarves', { status: 'published', publishedAt: '2026-11-02T14:00:00.000Z' }),
  ]);
  const table = await screen.findByRole('table', { name: 'Published posts' });
  expect(within(table).getByRole('columnheader', { name: 'Reach' })).toBeTruthy();
  expect(within(table).queryByRole('columnheader', { name: 'Reactions' })).toBeNull();
});
