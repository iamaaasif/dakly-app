// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { ConversationResponse } from '@dakly/contracts/chats';
import type { CommentResponse } from '@dakly/contracts/comments';
import type { SessionContext } from '@dakly/contracts/sessions';
import { ToastProvider } from '@dakly/ui/toast';

import { chatScreenQuerySchema } from '../chat-screen-query';
import { ChatsScreen } from './chats-screen';
import { ConversationMoreMenu } from './conversation-more-menu';
import { ShellNavigationCollapse } from '@/components/shell-navigation-collapse';
import { sessionContextKey } from '@/lib/session-context';

const release = vi.hoisted(() => ({ publicLinksAvailable: false }));

vi.mock('@dakly/contracts/order-link-availability', () => ({
  get publicOrderLinksAvailable() {
    return release.publicLinksAvailable;
  },
}));

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

const sadia: ConversationResponse = {
  id: '0193a3c0-7b1e-7c3a-9f00-5a1b2c3d4e5f',
  contactId: '0193a3c0-7b1e-7c3a-9f00-5a1b2c3d4e60',
  contactName: 'Sadia Islam',
  contactKind: 'customer',
  labels: [],
  channel: 'messenger',
  status: 'open',
  responder: 'ai',
  assigneeUserId: null,
  handoverReason: null,
  handoverSummary: null,
  handedOverAt: null,
  aiResumesAt: null,
  lastMessageAt: '2026-11-19T04:03:00.000000Z',
  lastMessagePreview: 'Price koto? Mirpur e delivery charge koto?',
  lastMessageFrom: 'customer',
  intentTag: 'price',
  suggestedReply: null,
  windowExpiresAt: null,
  unreadCount: 3,
};
const counts = {
  all: 13,
  mine: 6,
  unassigned: 3,
  unreplied: 2,
  ai_handling: 9,
  order_request: 4,
  not_customers: 0,
  spam: 2,
  unread: 1,
  needsYou: 1,
  snoozed: 0,
  resolved: 1,
};
const defaults = chatScreenQuerySchema.parse({});

let paths: string[] = [];

// One channel keeps the channel filter hidden and the inbox open.
let connectionKinds: string[] = ['whatsapp'];
let connectionsForbidden = false;
let connectionStatus = 'active';

function respond(list: () => Response) {
  vi.stubGlobal('fetch', async (path: string) => {
    paths.push(path);
    if (path.startsWith('/api/channel-connections') && connectionsForbidden)
      return Response.json(
        { error: { code: 'FORBIDDEN', message: 'No access' } },
        { status: 403, headers: { 'x-session-context': 'verified' } },
      );
    if (path.startsWith('/api/channel-connections'))
      return Response.json(
        {
          items: connectionKinds.map((kind) => ({ kind, status: connectionStatus })),
          nextCursor: null,
        },
        { headers: { 'x-session-context': 'verified' } },
      );
    return sidebarResponse(path) ?? list();
  });
}

const ok = (items: ConversationResponse[]) =>
  Response.json({ items, nextCursor: null }, { headers: { 'x-session-context': 'verified' } });

let pastOrders: unknown[] = [];
let autoReplyOn = true;

// The answers every chats screen asks for besides the chat itself.
function sidebarResponse(path: string) {
  const verified = { headers: { 'x-session-context': 'verified' } };
  if (path.startsWith('/api/conversations/counts')) return Response.json(counts, verified);
  if (path.startsWith('/api/conversations/assignees')) return Response.json([], verified);
  if (path.startsWith('/api/conversations/labels'))
    return Response.json(['VIP', 'Wholesale'], verified);
  if (path.startsWith('/api/ai-agent/settings'))
    return Response.json({ version: 1, isAutoReplyOn: autoReplyOn }, verified);
  if (path.startsWith('/api/orders?buyerContactId'))
    return Response.json({ items: pastOrders }, verified);
  return undefined;
}

let setNavigationCollapsed = vi.fn();

function show(query = defaults, access: Partial<SessionContext['currentStore']> = {}) {
  return renderWithChatSession(<ChatsScreen query={query} />, access);
}

function renderWithChatSession(
  view: ReactNode,
  access: Partial<SessionContext['currentStore']> = {},
) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const context: SessionContext = {
    user: { id: 'member', name: 'Member' },
    currentStore: {
      storeId: 'shop',
      name: 'Shop',
      canViewProducts: false,
      canEditProducts: false,
      canViewOrders: false,
      canEditOrders: false,
      canExportOrders: false,
      canPrintShippingLabels: false,
      canViewDueBook: false,
      canViewBilling: false,
      canEditDueBook: false,
      canViewCampaigns: false,
      canViewAnalytics: false,
      canChangeAttributionWindow: false,
      canEditCampaigns: false,
      canViewAutomations: false,
      canEditAutomations: false,
      canViewCustomers: false,
      canCreateCustomer: false,
      canExportCustomers: false,
      canViewSocial: false,
      canEditSocial: false,
      canViewChats: true,
      canEditChats: true,
      canViewSegments: false,
      canEditSegments: false,
      canViewTeam: false,
      canEditTeam: false,
      canApproveSupport: false,
      canTransferOwnership: false,
      canCloseStore: false,
      canViewStoreSettings: false,
      canEditStoreSettings: false,
      canChangeExtensions: false,
      ...access,
    } as NonNullable<SessionContext['currentStore']>,
    contextTag: 'verified',
    hasMemberships: true,
  };
  client.setQueryData(sessionContextKey, context);
  return render(view, {
    wrapper: ({ children }) => (
      <ShellNavigationCollapse value={setNavigationCollapsed}>
        <QueryClientProvider client={client}>
          <ToastProvider>{children}</ToastProvider>
        </QueryClientProvider>
      </ShellNavigationCollapse>
    ),
  });
}

let wideScreen = true;

beforeEach(() => {
  release.publicLinksAvailable = false;
  vi.stubGlobal('matchMedia', () => ({
    matches: wideScreen,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  wideScreen = true;
  setNavigationCollapsed = vi.fn();
  paths = [];
  connectionKinds = ['whatsapp'];
  connectionsForbidden = false;
  connectionStatus = 'active';
  pastOrders = [];
  autoReplyOn = true;
});

describe('Chat list', () => {
  it('collapses and reopens the Inbox folders', async () => {
    respond(() => ok([sadia]));
    show();
    const toggle = await screen.findByRole('button', { name: 'Collapse inbox folders' });
    expect(screen.getByRole('navigation', { name: 'Chat folders' })).toBeTruthy();
    await userEvent.click(toggle);
    expect(
      screen.getByRole('button', { name: 'Expand inbox folders' }).getAttribute('aria-expanded'),
    ).toBe('false');
    expect(screen.queryByRole('navigation', { name: 'Chat folders' })).toBeNull();
    const toolbar = screen.getByRole('group', { name: 'Inbox controls' });
    expect(within(toolbar).getByRole('heading', { name: 'Inbox' })).toBeTruthy();
    expect(document.activeElement).toBe(
      within(toolbar).getByRole('button', { name: 'Expand inbox folders' }),
    );
    expect(await screen.findByText('Sadia Islam')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Expand inbox folders' }));
    expect(
      screen.getByRole('button', { name: 'Collapse inbox folders' }).getAttribute('aria-expanded'),
    ).toBe('true');
    expect(screen.getByRole('navigation', { name: 'Chat folders' })).toBeTruthy();
  });

  it('shows the main navigation as an icon rail while the Inbox is open', async () => {
    respond(() => ok([sadia]));
    const { unmount } = show();
    expect(await screen.findByText('Sadia Islam')).toBeTruthy();
    expect(setNavigationCollapsed).toHaveBeenLastCalledWith(true);
    unmount();
    expect(setNavigationCollapsed).toHaveBeenLastCalledWith(false);
  });

  it('starts with the Inbox folders collapsed on a narrow screen', async () => {
    wideScreen = false;
    respond(() => ok([sadia]));
    show();
    expect(await screen.findByText('Sadia Islam')).toBeTruthy();
    expect(screen.queryByRole('navigation', { name: 'Chat folders' })).toBeNull();
    expect(
      screen.getByRole('button', { name: 'Expand inbox folders' }).getAttribute('aria-expanded'),
    ).toBe('false');
    expect(screen.getByRole('combobox', { name: 'Chat folder' })).toBeTruthy();
  });

  it('opens every filter in one sheet on a phone and counts the ones that are on', async () => {
    respond(() => ok([sadia]));
    show(chatScreenQuerySchema.parse({ state: 'snoozed', sort: 'unread' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Filters, 2 on' }));
    const sheet = await screen.findByRole('dialog', { name: 'Filter chats' });
    for (const label of ['Chat folder', 'Chat state', 'Sort chats'])
      expect(within(sheet).getByRole('combobox', { name: label })).toBeTruthy();
    expect(within(sheet).getByRole('button', { name: 'Clear all' })).toBeTruthy();
  });

  it('says why a chat needs the team on its row', async () => {
    respond(() =>
      ok([{ ...sadia, status: 'needs_you', responder: 'human', handoverReason: 'refund' }]),
    );
    show();
    expect(await screen.findByText('Needs you · Refund or exchange')).toBeTruthy();
  });

  it('says who wrote last and whether the customer still owes an answer', async () => {
    const recent = new Date(Date.now() - 5 * 60_000).toISOString();
    respond(() =>
      ok([
        { ...sadia, lastMessageFrom: 'ai', lastMessageAt: recent, contactKind: 'lead' },
        {
          ...sadia,
          id: '0193a3c0-7b1e-7c3a-9f00-5a1b2c3d4e61',
          contactName: 'Mitu Akter',
          lastMessageFrom: 'user',
          lastMessageAt: '2026-11-09T04:03:00.000000Z',
        },
      ]),
    );
    show();
    expect(await screen.findByText(`Dakly AI: ${sadia.lastMessagePreview}`)).toBeTruthy();
    expect(screen.getByText(`You: ${sadia.lastMessagePreview}`)).toBeTruthy();
    expect(screen.getByText('Waiting for them')).toBeTruthy();
    expect(screen.getByText('No reply')).toBeTruthy();
    expect(screen.getAllByText('Lead saved')).toHaveLength(1);
  });

  it('shows the product on a saved later lead', async () => {
    respond(() =>
      ok([
        {
          ...sadia,
          laterLead: {
            productId: '0193a3c0-7b1e-7c3a-9f00-5a1b2c3d4e66',
            productName: 'জামদানি শাড়ি',
            followUpAt: '2026-11-10T04:00:00.000Z',
          },
        },
      ]),
    );
    show();
    expect(await screen.findByText('Lead saved · জামদানি শাড়ি')).toBeTruthy();
  });

  it('marks the chats assigned to you and shows recent activity in minutes', async () => {
    const fiveMinutesAgo = new Date(Date.now() - 5 * 60_000).toISOString();
    respond(() =>
      ok([
        { ...sadia, assigneeUserId: 'member', lastMessageAt: fiveMinutesAgo },
        { ...sadia, id: '0193a3c0-7b1e-7c3a-9f00-5a1b2c3d4e61', contactName: 'Rumana Akter' },
      ]),
    );
    show();
    expect(await screen.findByText('5 min')).toBeTruthy();
    expect(screen.getAllByText('Assigned to you')).toHaveLength(1);
  });

  it('shows each chat with its name, last message and unread count, and the folder counts', async () => {
    respond(() => ok([sadia]));
    show();
    expect(await screen.findByText('Sadia Islam')).toBeTruthy();
    expect(screen.getByText('Price koto? Mirpur e delivery charge koto?')).toBeTruthy();
    expect(screen.getByText('Unread:').parentElement?.textContent).toBe('Unread: 3');
    expect(await screen.findByRole('link', { name: /AI handling\s*9/ })).toBeTruthy();
    expect(
      screen
        .getByRole('link', { name: /All conversations\s*1\s*unread\s*13/ })
        .getAttribute('aria-current'),
    ).toBe('page');
    expect(screen.getByRole('link', { name: /Spam\s*2/ })).toBeTruthy();
  });

  it('caps a long unread count so it stays inside its badge', async () => {
    respond(() => ok([{ ...sadia, unreadCount: 120 }]));
    show();
    expect(await screen.findByText('Sadia Islam')).toBeTruthy();
    expect(screen.getByText('Unread:').parentElement?.textContent).toBe('Unread: 99+');
  });

  it('marks Resolved, not All conversations, while the resolved chats are shown', async () => {
    respond(() => ok([]));
    show(chatScreenQuerySchema.parse({ state: 'resolved' }));
    const resolved = await screen.findByRole('link', { name: /Resolved\s*1/ });
    expect(resolved.getAttribute('aria-current')).toBe('page');
    expect(
      screen.getByRole('link', { name: /All conversations/ }).getAttribute('aria-current'),
    ).toBeNull();
    expect(screen.getByRole('link', { name: /Mine\s*6/ }).getAttribute('href')).toBe(
      '/chats?folder=mine',
    );
  });

  it('asks for the chats of the chosen folder, state and channel', async () => {
    respond(() => ok([]));
    show(chatScreenQuerySchema.parse({ folder: 'mine', state: 'snoozed', channel: 'whatsapp' }));
    expect(await screen.findByText('No chats here yet.')).toBeTruthy();
    const list = paths.find((path) => path.startsWith('/api/conversations?'))!;
    const params = new URL(list, 'http://shop.test').searchParams;
    expect(params.get('folder')).toBe('mine');
    expect(params.get('state')).toBe('snoozed');
    expect(params.get('channel')).toBe('whatsapp');
  });

  it('lists only the connected channels, with Comments for a Page or Instagram', async () => {
    connectionKinds = ['facebook_page', 'whatsapp'];
    respond(() => ok([]));
    show();
    await userEvent.click(await screen.findByRole('button', { name: 'All channels' }));
    expect(await screen.findByRole('link', { name: 'Messenger' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'WhatsApp' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Comments' })).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Instagram' })).toBeNull();
  });

  it('shows every channel to staff who cannot read the channel connections', async () => {
    connectionsForbidden = true;
    respond(() => ok([]));
    show();
    await userEvent.click(await screen.findByRole('button', { name: 'All channels' }));
    expect(await screen.findByRole('link', { name: 'Instagram' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'WhatsApp' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Comments' })).toBeTruthy();
  });

  it('asks the shop to connect a channel when none is connected', async () => {
    connectionKinds = [];
    respond(() => ok([]));
    show();
    // The inbox must not paint first and then turn into the Connect page.
    expect(screen.queryByRole('group', { name: 'Inbox controls' })).toBeNull();
    expect(await screen.findByRole('heading', { name: 'Connect your channel' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Connect with Channel' }).getAttribute('href')).toBe(
      '/integrations',
    );
    expect(screen.queryByText('No chats here yet.')).toBeNull();
  });

  it('keeps the inbox when the only channel is disconnected', async () => {
    connectionKinds = ['whatsapp'];
    connectionStatus = 'disconnected';
    respond(() => ok([]));
    show();
    expect(await screen.findByText('No chats here yet.')).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Connect your channel' })).toBeNull();
  });

  it('hides the channel filter when only one channel is connected', async () => {
    connectionKinds = ['whatsapp'];
    respond(() => ok([]));
    show();
    await screen.findByText('No chats here yet.');
    await waitFor(() =>
      expect(paths.some((path) => path.startsWith('/api/channel-connections'))).toBe(true),
    );
    expect(screen.queryByRole('button', { name: /Channels$/ })).toBeNull();
  });

  it('offers a retry when the list fails', async () => {
    respond(() =>
      Response.json(
        { error: { code: 'CHATS_DISABLED', message: 'Chats is not turned on' } },
        { status: 403, headers: { 'x-session-context': 'verified' } },
      ),
    );
    show();
    expect(await screen.findByText('Chats is not turned on')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
  });
});

describe('Conversation', () => {
  const chatId = sadia.id;
  const inbound = {
    id: 'm1',
    kind: 'text',
    direction: 'in',
    body: 'Price koto?',
    authorType: 'customer',
    authorUserId: null,
    status: 'received',
    sourceType: 'chat',
    createdAt: '2026-11-19T04:03:00.000000Z',
    sentAt: null,
    failureReason: null,
  };
  const verified = { headers: { 'x-session-context': 'verified' } };
  const posts: { path: string; body: unknown }[] = [];
  const saved: (typeof inbound)[] = [];
  const kurti = {
    id: 'p1',
    name: 'Women Kurti',
    pricePoisha: 125000,
    status: 'active',
  };
  const photoId = '0190a0b1-0000-7000-8000-000000000001';
  const hiddenKurti = { ...kurti, id: 'p2', name: 'Old Kurti', status: 'hidden' };
  // What the reply box tools read, by path prefix.
  const referenceData = {
    '/api/products': { items: [kurti, hiddenKurti], nextCursor: null },
    '/api/order-links/p1': { url: 'https://dakly.shop/o/wowapps/p1' },
    '/api/saved-replies': {
      items: [{ id: 's1', title: 'Delivery time', body: 'Dhaka te 2 din lagbe', shortcut: null }],
    },
  };

  // The browser asks the API for an upload link, then puts the photo straight into storage.
  function photoUpload(path: string, init?: RequestInit) {
    if (init?.method === 'PUT') return new Response(null, { status: 200 });
    if (path.endsWith('/photos/upload-url'))
      return Response.json({ fileId: photoId, uploadUrl: 'https://storage.test/up' }, verified);
  }

  // AI rewrite answers with the typed reply polished; Write with AI with a fresh answer.
  function replyDraft(path: string, init?: RequestInit) {
    if (!path.endsWith('/reply-drafts')) return undefined;
    const input = JSON.parse(String(init?.body)) as { mode: string; text?: string };
    const text = input.mode === 'rewrite' ? `Ji apu, ${input.text}.` : 'Ji apu, M ar L size ache.';
    return Response.json({ text }, verified);
  }

  // Records what the screen sent and answers like the API, failing the first `failures` sends.
  function savePost(path: string, body: string, failures: number) {
    posts.push({ path, body: JSON.parse(body) });
    if (posts.length <= failures)
      return Response.json(
        { error: { code: 'CHAT_SEND_FAILED', message: 'Could not send reply' } },
        { ...verified, status: 503 },
      );
    saved.push({
      ...inbound,
      id: 'm2',
      direction: 'out',
      authorType: 'user',
      status: 'sent',
      body: (JSON.parse(body) as { body: string }).body,
    });
    return Response.json({ messageId: 'sent' }, verified);
  }

  function respondToThread(
    windowExpiresAt: string | null,
    failures = 0,
    change: Partial<ConversationResponse> = {},
  ) {
    vi.stubGlobal('fetch', async (path: string, init?: RequestInit) => {
      const fixed = photoUpload(path, init) ?? replyDraft(path, init) ?? sidebarResponse(path);
      if (fixed) return fixed;
      if (init?.method === 'POST') return savePost(path, String(init.body ?? '{}'), failures);
      if (path.startsWith(`/api/conversations/${chatId}/messages`))
        return Response.json({ items: [...saved, inbound], nextCursor: null }, verified);
      if (path.startsWith(`/api/conversations/${chatId}`))
        return Response.json({ ...sadia, unreadCount: 0, windowExpiresAt, ...change }, verified);
      const reference = Object.entries(referenceData).find(([prefix]) => path.startsWith(prefix));
      return reference ? Response.json(reference[1], verified) : ok([sadia]);
    });
  }

  afterEach(() => {
    posts.length = 0;
    saved.length = 0;
  });

  it("sends the AI's suggested reply or puts it in the box to edit", async () => {
    const open = new Date(Date.now() + 22 * 3_600_000).toISOString();
    const draft = { suggestedReply: 'Ji, size bodlano jabe.', handoverReason: 'refund' as const };
    respondToThread(open, 0, draft);
    const view = show(chatScreenQuerySchema.parse({ chat: chatId }));
    const card = await screen.findByRole('region', { name: 'Suggested reply' });
    expect(within(card).getByText('Refund or exchange · suggested reply')).toBeTruthy();
    await userEvent.click(within(card).getByRole('button', { name: 'Edit' }));
    expect((screen.getByLabelText('Write a reply') as HTMLTextAreaElement).value).toBe(
      'Ji, size bodlano jabe.',
    );
    expect(screen.queryByRole('region', { name: 'Suggested reply' })).toBeNull();
    expect(posts).toEqual([]);
    view.unmount();

    show(chatScreenQuerySchema.parse({ chat: chatId }));
    const again = await screen.findByRole('region', { name: 'Suggested reply' });
    await userEvent.click(within(again).getByRole('button', { name: 'Send' }));
    expect(posts.map(({ body }) => (body as { body: string }).body)).toEqual([
      'Ji, size bodlano jabe.',
    ]);
  });

  it('shows the thread with the reply window and sends a reply', async () => {
    respondToThread(new Date(Date.now() + 22 * 3_600_000).toISOString());
    show(chatScreenQuerySchema.parse({ chat: chatId }));
    expect(await screen.findByText('Price koto?')).toBeTruthy();
    expect(await screen.findByText('Reply within 22 h')).toBeTruthy();
    await userEvent.type(screen.getByLabelText('Write a reply'), 'Ji, 1300 taka');
    await userEvent.click(screen.getByRole('button', { name: 'Send reply' }));
    // The words move from the box into the thread at once, before the server answers.
    expect((screen.getByLabelText('Write a reply') as HTMLTextAreaElement).value).toBe('');
    expect(await screen.findByText('Ji, 1300 taka')).toBeTruthy();
    await waitFor(() => expect(posts).toHaveLength(1));
    expect(posts[0]!.path).toBe(`/api/conversations/${chatId}/replies`);
    expect(posts[0]!.body).toMatchObject({ body: 'Ji, 1300 taka' });
  });

  it('quotes a customer message into the reply and preserves both drafts', async () => {
    respondToThread(new Date(Date.now() + 3_600_000).toISOString());
    show(chatScreenQuerySchema.parse({ chat: chatId }));
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText('Write a reply'), 'I can help.');
    await user.click(screen.getByRole('tab', { name: 'Internal note' }));
    await user.type(screen.getByLabelText('Write an internal note'), 'Private details');
    await user.click(screen.getByRole('button', { name: 'Quote customer message' }));
    expect(screen.getByLabelText<HTMLTextAreaElement>('Write a reply').value).toBe(
      '> Price koto?\n\nI can help.',
    );
    expect(posts).toEqual([]);
    await user.click(screen.getByRole('tab', { name: 'Internal note' }));
    expect(screen.getByLabelText<HTMLTextAreaElement>('Write an internal note').value).toBe(
      'Private details',
    );
  });

  it('keeps private note drafts out of replies and restores each draft when switching tabs', async () => {
    respondToThread(new Date(Date.now() + 3_600_000).toISOString());
    show(chatScreenQuerySchema.parse({ chat: chatId }));
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText('Write a reply'), 'Thanks for your message');
    await user.click(screen.getByRole('tab', { name: 'Internal note' }));
    const note = screen.getByLabelText<HTMLTextAreaElement>('Write an internal note');
    expect(note.value).toBe('');
    await user.type(note, 'Private customer follow-up');
    await user.click(screen.getByRole('tab', { name: 'Reply' }));
    expect(screen.getByLabelText<HTMLTextAreaElement>('Write a reply').value).toBe(
      'Thanks for your message',
    );
    await user.click(screen.getByRole('button', { name: 'Send reply' }));
    await waitFor(() => expect(posts[0]?.body).toMatchObject({ body: 'Thanks for your message' }));
    await user.click(screen.getByRole('tab', { name: 'Internal note' }));
    expect(screen.getByLabelText<HTMLTextAreaElement>('Write an internal note').value).toBe(
      'Private customer follow-up',
    );
  });

  it('restores a failed reply and reuses its key only when the same text is retried', async () => {
    respondToThread(new Date(Date.now() + 3_600_000).toISOString(), 2);
    show(chatScreenQuerySchema.parse({ chat: chatId }));
    const user = userEvent.setup();
    const input = await screen.findByLabelText<HTMLTextAreaElement>('Write a reply');
    await user.type(input, 'First reply');
    await user.keyboard('{Control>}{Enter}{/Control}');
    await waitFor(() => expect(input.value).toBe('First reply'));
    expect(await screen.findByText('Could not send reply')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Send reply' }));
    await waitFor(() => expect(input.value).toBe('First reply'));
    expect(posts).toHaveLength(2);
    expect(posts[1]?.body).toEqual(posts[0]?.body);

    await user.clear(input);
    await user.type(input, 'Edited reply');
    await user.click(screen.getByRole('button', { name: 'Send reply' }));
    await waitFor(() => expect(posts).toHaveLength(3));
    expect(posts[2]?.body).toMatchObject({ body: 'Edited reply' });
    expect((posts[2]?.body as { operationKey: string }).operationKey).not.toBe(
      (posts[0]?.body as { operationKey: string }).operationKey,
    );
  });

  it('keeps the extra tools behind a button the phone can open and close', async () => {
    respondToThread(new Date(Date.now() + 3_600_000).toISOString());
    show(chatScreenQuerySchema.parse({ chat: chatId }));
    const toggle = await screen.findByRole('button', { name: 'Show extras' });
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    await userEvent.click(toggle);
    const hide = screen.getByRole('button', { name: 'Hide extras' });
    expect(hide.getAttribute('aria-expanded')).toBe('true');
    expect(document.getElementById(hide.getAttribute('aria-controls') ?? '')).toBeTruthy();
  });

  it('fills the box from a saved reply the staff member picks', async () => {
    respondToThread(new Date(Date.now() + 3_600_000).toISOString());
    show(chatScreenQuerySchema.parse({ chat: chatId }));
    await userEvent.click(await screen.findByRole('button', { name: 'Saved replies' }));
    await userEvent.click(await screen.findByRole('menuitem', { name: /Delivery time/ }));
    expect((screen.getByLabelText('Write a reply') as HTMLTextAreaElement).value).toBe(
      'Dhaka te 2 din lagbe',
    );
  });

  it('offers product cards without offering a public order link in release 1', async () => {
    respondToThread(new Date(Date.now() + 3_600_000).toISOString());
    show(chatScreenQuerySchema.parse({ chat: chatId }), { canViewProducts: true });
    expect(await screen.findByRole('button', { name: 'Send product' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Order link' })).toBeNull();
  });

  it('sends a product card and adds an order link under the typed reply when links are available', async () => {
    release.publicLinksAvailable = true;
    respondToThread(new Date(Date.now() + 3_600_000).toISOString());
    const view = show(chatScreenQuerySchema.parse({ chat: chatId }));
    await screen.findByRole('button', { name: 'Saved replies' });
    expect(screen.queryByRole('button', { name: 'Send product' })).toBeNull();
    view.unmount();

    show(chatScreenQuerySchema.parse({ chat: chatId }), { canViewProducts: true });
    await userEvent.click(await screen.findByRole('button', { name: 'Send product' }));
    const products = await screen.findByRole('menu', { name: 'Send product' });
    expect(within(products).queryByText('Old Kurti')).toBeNull();
    await userEvent.click(within(products).getByRole('menuitem', { name: /Women Kurti/ }));
    await waitFor(() => expect(posts).toHaveLength(1));
    expect(posts[0]).toMatchObject({
      path: `/api/conversations/${chatId}/products`,
      body: { productId: 'p1' },
    });

    await userEvent.type(screen.getByLabelText('Write a reply'), 'Order korte link e jan');
    await userEvent.click(screen.getByRole('button', { name: 'Order link' }));
    const links = await screen.findByRole('menu', { name: 'Order link' });
    expect(within(links).queryByText('Old Kurti')).toBeNull();
    await userEvent.click(within(links).getByRole('menuitem', { name: /Women Kurti/ }));
    await waitFor(() =>
      expect((screen.getByLabelText('Write a reply') as HTMLTextAreaElement).value).toBe(
        'Order korte link e jan\nhttps://dakly.shop/o/wowapps/p1',
      ),
    );
  });

  it('sends an attached photo on its own and adds an emoji to the reply', async () => {
    respondToThread(new Date(Date.now() + 3_600_000).toISOString());
    show(chatScreenQuerySchema.parse({ chat: chatId }));
    const photo = new File([new Uint8Array(1200)], 'kurti.jpg', { type: 'image/jpeg' });
    await userEvent.upload(await screen.findByLabelText('Photo to attach'), photo);
    expect(await screen.findByText('kurti.jpg')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Send reply' }));
    await waitFor(() => expect(posts).toHaveLength(1));
    expect(posts[0]).toMatchObject({
      path: `/api/conversations/${chatId}/replies`,
      body: {
        body: '',
        photo: { fileId: photoId, contentType: 'image/jpeg', sizeBytes: 1200 },
      },
    });
    expect(screen.queryByText('kurti.jpg')).toBeNull();

    await userEvent.click(screen.getByRole('button', { name: 'Add emoji' }));
    await userEvent.click(screen.getByRole('menuitem', { name: '🙏' }));
    expect((screen.getByLabelText('Write a reply') as HTMLTextAreaElement).value).toBe('🙏');
  });

  it('polishes the typed reply with AI rewrite and drafts one with Write with AI', async () => {
    respondToThread(new Date(Date.now() + 3_600_000).toISOString());
    show(chatScreenQuerySchema.parse({ chat: chatId }));
    const box = (await screen.findByLabelText('Write a reply')) as HTMLTextAreaElement;
    const rewrite = screen.getByRole('button', { name: 'AI rewrite' });
    expect((rewrite as HTMLButtonElement).disabled).toBe(true);
    await userEvent.type(box, 'size ase');
    await userEvent.click(rewrite);
    await waitFor(() => expect(box.value).toBe('Ji apu, size ase.'));
    await userEvent.click(screen.getByRole('button', { name: 'Write with AI' }));
    await waitFor(() => expect(box.value).toBe('Ji apu, M ar L size ache.'));
    expect(posts).toEqual([]);
  });

  it('saves an internal note and keeps the reply box off when the window is closed', async () => {
    respondToThread(null);
    show(chatScreenQuerySchema.parse({ chat: chatId }));
    expect(await screen.findByText('Reply window closed')).toBeTruthy();
    expect((screen.getByLabelText('Write a reply') as HTMLTextAreaElement).disabled).toBe(true);
    await userEvent.click(screen.getByRole('tab', { name: 'Internal note' }));
    await userEvent.type(screen.getByLabelText('Write an internal note'), 'Call at 5');
    await userEvent.click(screen.getByRole('button', { name: 'Save note' }));
    await waitFor(() => expect(posts).toHaveLength(1));
    expect(posts[0]!.path).toBe(`/api/conversations/${chatId}/notes`);
  });
});

describe('Conversation actions', () => {
  const verified = { headers: { 'x-session-context': 'verified' } };
  const chatId = sadia.id;
  const sent: { method: string; path: string; body: unknown }[] = [];

  function respondToActions(chat: Partial<ConversationResponse>) {
    const fetcher = vi.fn(async (path: string, init?: RequestInit) => {
      if (init?.method && init.method !== 'GET') {
        sent.push({
          method: init.method,
          path,
          body: init.body ? JSON.parse(String(init.body)) : null,
        });
        return Response.json({ ...sadia, ...chat }, verified);
      }
      if (path.startsWith('/api/conversations/assignees'))
        return Response.json(
          [
            { userId: 'member', name: 'Member' },
            { userId: 'rina', name: 'Rina' },
          ],
          verified,
        );
      if (path === `/api/contacts/${sadia.contactId}`)
        return Response.json({ kind: sadia.contactKind, phone: null, isBlocked: false }, verified);
      if (path.startsWith(`/api/conversations/${chatId}/messages`))
        return Response.json({ items: [], nextCursor: null }, verified);
      if (path.startsWith(`/api/conversations/${chatId}`))
        return Response.json({ ...sadia, unreadCount: 0, ...chat }, verified);
      return sidebarResponse(path) ?? ok([sadia]);
    });
    vi.stubGlobal('fetch', fetcher);
    return fetcher;
  }

  afterEach(() => {
    sent.length = 0;
  });

  it('takes over a chat the AI is handling', async () => {
    respondToActions({});
    show(chatScreenQuerySchema.parse({ chat: chatId }));
    expect(await screen.findByText('Dakly AI is handling this chat')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Take over' }));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]).toMatchObject({
      method: 'POST',
      path: `/api/conversations/${chatId}/take-over`,
    });
    expect(
      await screen.findByText("You're handling this chat. Dakly AI paused here."),
    ).toBeTruthy();
  });

  it('adds, creates and removes labels', async () => {
    respondToActions({ labels: ['VIP'] });
    show(chatScreenQuerySchema.parse({ chat: chatId }));
    await userEvent.click(await screen.findByRole('button', { name: /^Label/ }));
    expect(
      (await screen.findByRole('checkbox', { name: 'VIP' })).getAttribute('aria-checked'),
    ).toBe('true');
    await userEvent.click(screen.getByRole('checkbox', { name: 'Wholesale' }));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]).toMatchObject({
      path: `/api/conversations/${chatId}/labels`,
      body: { label: 'Wholesale', change: 'add' },
    });
    await userEvent.click(screen.getByRole('checkbox', { name: 'VIP' }));
    await waitFor(() => expect(sent).toHaveLength(2));
    expect(sent[1]!.body).toEqual({ label: 'VIP', change: 'remove' });
    await userEvent.type(screen.getByLabelText('New label'), ' Eid ');
    await userEvent.click(screen.getByRole('button', { name: 'Add' }));
    await waitFor(() => expect(sent).toHaveLength(3));
    expect(sent[2]!.body).toEqual({ label: 'Eid', change: 'add' });
  });

  it('says so when the AI is assigned the chat but auto-reply is off', async () => {
    autoReplyOn = false;
    respondToActions({});
    show(chatScreenQuerySchema.parse({ chat: chatId }), { canEditStoreSettings: true });
    expect(
      await screen.findByText(/AI auto-reply is off, so Dakly AI will not answer/),
    ).toBeTruthy();
    expect(screen.queryByText('Dakly AI is handling this chat')).toBeNull();
    expect(screen.getByRole('link', { name: 'Turn on AI auto-reply' })).toBeTruthy();
    autoReplyOn = true;
  });

  it('shows the auto-reply-off notice without a link to someone who cannot change settings', async () => {
    autoReplyOn = false;
    respondToActions({});
    show(chatScreenQuerySchema.parse({ chat: chatId }), { canEditStoreSettings: false });
    expect(
      await screen.findByText(/AI auto-reply is off, so Dakly AI will not answer/),
    ).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Turn on AI auto-reply' })).toBeNull();
    autoReplyOn = true;
  });

  it('hands a chat back to the AI', async () => {
    respondToActions({ responder: 'human' });
    show(chatScreenQuerySchema.parse({ chat: chatId }));
    await userEvent.click(await screen.findByRole('button', { name: 'Back to AI' }));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]!.path).toBe(`/api/conversations/${chatId}/return-to-ai`);
    expect(await screen.findByText('Dakly AI is handling this chat again.')).toBeTruthy();
  });

  it('shows the hand-over summary while people handle the chat, and not while the AI does', async () => {
    const summary = 'Karim, 01712345678, order 1042 not delivered. Checked: shipped by Pathao.';
    respondToActions({ responder: 'human', handoverReason: 'complaint', handoverSummary: summary });
    show(chatScreenQuerySchema.parse({ chat: chatId }));
    expect(await screen.findByText('Your team is handling this chat')).toBeTruthy();
    expect(screen.getByText('· Complaint')).toBeTruthy();
    expect(screen.getByText(summary)).toBeTruthy();
    cleanup();
    respondToActions({ responder: 'ai', handoverSummary: null });
    show(chatScreenQuerySchema.parse({ chat: chatId }));
    expect(await screen.findByText('Dakly AI is handling this chat')).toBeTruthy();
    expect(screen.queryByText(/Handover summary/)).toBeNull();
  });

  it('marks a chat done, and offers Reopen once it is', async () => {
    respondToActions({});
    show(chatScreenQuerySchema.parse({ chat: chatId }));
    await userEvent.click(await screen.findByRole('button', { name: 'Done' }));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]).toMatchObject({ method: 'PATCH', body: { status: 'done' } });
    cleanup();
    respondToActions({ status: 'done' });
    show(chatScreenQuerySchema.parse({ chat: chatId }));
    expect(await screen.findByRole('button', { name: 'Reopen' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Done' })).toBeNull();
  });

  it('marks the contact as not a customer from the conversation menu', async () => {
    HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) {
      this.setAttribute('open', '');
    };
    HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) {
      this.removeAttribute('open');
    };
    respondToActions({});
    renderWithChatSession(<ConversationMoreMenu conversation={sadia} />);
    fireEvent.keyDown(await screen.findByRole('button', { name: 'More chat actions' }), {
      key: 'Enter',
    });
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Mark as not a customer' }));
    const dialog = await screen.findByRole('dialog', { name: 'Mark as not a customer' });
    fireEvent.click(within(dialog).getByRole('radio', { name: 'Courier' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Mark as not a customer' }));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]).toMatchObject({
      method: 'PATCH',
      path: `/api/conversations/${chatId}/not-a-customer`,
      body: { reason: 'courier' },
    });
    await waitFor(() => expect(dialog.isConnected).toBe(false));
  });

  it('keeps a failed block open, then reads the saved state after retry', async () => {
    HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) {
      this.setAttribute('open', '');
    };
    HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) {
      this.removeAttribute('open');
    };
    const contactPath = `/api/contacts/${sadia.contactId}`;
    let isBlocked = false;
    let reject = true;
    const changes: boolean[] = [];
    vi.stubGlobal('fetch', async (path: string, init?: RequestInit) => {
      if (path === contactPath) return Response.json({ isBlocked }, verified);
      if (path === contactPath + '/blocked' && init?.method === 'PATCH') {
        const input = JSON.parse(String(init.body)) as { isBlocked: boolean };
        changes.push(input.isBlocked);
        if (reject) {
          reject = false;
          return Response.json(
            { error: { code: 'UNAVAILABLE', message: 'Try again in a moment.' } },
            { ...verified, status: 503 },
          );
        }
        isBlocked = input.isBlocked;
        return new Response(null, { ...verified, status: 204 });
      }
      throw new Error(`Unexpected request: ${path}`);
    });
    renderWithChatSession(<ConversationMoreMenu conversation={sadia} />, {
      canViewCustomers: true,
      canCreateCustomer: true,
    });
    const more = screen.getByRole('button', { name: 'More chat actions' });
    fireEvent.keyDown(more, { key: 'Enter' });
    fireEvent.click(await screen.findByRole('menuitem', { name: /^Block$/ }));
    const dialog = await screen.findByRole('dialog', { name: 'Block contact?' });
    expect(changes).toEqual([]);
    const confirm = within(dialog).getByRole('button', { name: /^Block$/ });
    fireEvent.click(confirm);
    expect((await within(dialog).findByRole('alert')).textContent).toBe('Try again in a moment.');
    expect(isBlocked).toBe(false);
    fireEvent.click(confirm);
    await waitFor(() => expect(dialog.isConnected).toBe(false));
    fireEvent.keyDown(more, { key: 'Enter' });
    expect(await screen.findByRole('menuitem', { name: /^Unblock$/ })).toBeTruthy();
    expect(changes).toEqual([true, true]);
  });

  it('links to the customer profile for a member who can read customers and chats', async () => {
    const fetcher = respondToActions({});
    show(chatScreenQuerySchema.parse({ chat: chatId }), {
      canEditChats: false,
      canViewCustomers: true,
    });
    await waitFor(() => {
      expect(fetcher).toHaveBeenCalledWith(`/api/contacts/${sadia.contactId}`, expect.anything());
    });
    await userEvent.click(await screen.findByRole('button', { name: 'More chat actions' }));
    expect(
      (await screen.findByRole('menuitem', { name: 'Open customer profile' })).getAttribute('href'),
    ).toBe(`/customers/${sadia.contactId}`);
    expect(screen.queryByRole('menuitem', { name: 'Mark as not a customer' })).toBeNull();
    expect(screen.queryByRole('menuitem', { name: /^Block$/ })).toBeNull();
  });

  it('shows no actions to a member who can only read chats', async () => {
    respondToActions({});
    show(chatScreenQuerySchema.parse({ chat: chatId }), { canEditChats: false });
    expect(await screen.findByText('Dakly AI is handling this chat')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Take over' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Done' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'More chat actions' })).toBeNull();
  });
});

describe('Customer panel', () => {
  const chatId = sadia.id;
  const verified = { headers: { 'x-session-context': 'verified' } };
  const posts: { path: string; body: unknown }[] = [];
  const kurti = {
    id: '0193a3c0-7b1e-7c3a-9f00-5a1b2c3d4e80',
    name: "Women's Kurti",
    isStockTracked: true,
    variants: [
      {
        id: '0193a3c0-7b1e-7c3a-9f00-5a1b2c3d4e81',
        title: 'M',
        isDefault: false,
        pricePoisha: 130000,
        available: 3,
        photoUrl: null,
      },
      {
        id: '0193a3c0-7b1e-7c3a-9f00-5a1b2c3d4e82',
        title: 'L',
        isDefault: false,
        pricePoisha: 130000,
        available: 0,
        photoUrl: null,
      },
    ],
  };

  function areasFor(path: string) {
    const parent = new URL(path, 'http://shop.test').searchParams.get('parentId');
    const items = parent
      ? [{ id: 301, name: 'Dhaka', parentId: 1 }]
      : [{ id: 1, name: 'Dhaka division', parentId: null }];
    return { items, nextCursor: null };
  }

  function respondToPanel() {
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    );
    vi.stubGlobal('fetch', async (path: string, init?: RequestInit) => {
      if (init?.method === 'POST') {
        posts.push({ path, body: JSON.parse(String(init.body)) });
        return Response.json({ id: 'order-1', number: 1004 }, { status: 201, ...verified });
      }
      if (path.startsWith('/api/contacts/'))
        return Response.json(
          {
            id: sadia.contactId,
            name: 'Sadia Islam',
            phone: '01712345678',
            kind: 'chat_only',
            tags: [],
            createdAt: '2026-11-19T04:00:00Z',
          },
          verified,
        );
      if (path.startsWith('/api/orders/catalogue'))
        return Response.json({ items: [kurti], nextCursor: null }, verified);
      if (path.startsWith('/api/delivery-zones/charge'))
        return Response.json({ chargePoisha: 6000 }, verified);
      if (path.startsWith('/api/areas')) return Response.json(areasFor(path), verified);
      const sidebar = sidebarResponse(path);
      if (sidebar) return sidebar;
      if (path.startsWith(`/api/conversations/${chatId}/messages`))
        return Response.json({ items: [], nextCursor: null }, verified);
      if (path.startsWith(`/api/conversations/${chatId}`))
        return Response.json({ ...sadia, unreadCount: 0 }, verified);
      return ok([sadia]);
    });
  }

  afterEach(() => {
    posts.length = 0;
  });

  it('shows the customer status, name and phone', async () => {
    respondToPanel();
    show(chatScreenQuerySchema.parse({ chat: chatId }), {
      canViewCustomers: true,
      canEditOrders: true,
    });
    expect(await screen.findByText('Not a lead yet')).toBeTruthy();
    expect(await screen.findByText('01712-345678')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'View in Customers' }).getAttribute('href')).toBe(
      `/customers/${sadia.contactId}`,
    );
  });

  it('shows a new customer with no delivery history, and keeps the Media and Ask Dakly tabs off', async () => {
    pastOrders = [];
    respondToPanel();
    show(chatScreenQuerySchema.parse({ chat: chatId }), { canViewOrders: true });
    expect(await screen.findByText('New customer')).toBeTruthy();
    expect(screen.getByText('No delivery history yet.')).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'Order' }).getAttribute('data-state')).toBe('active');
    expect((screen.getByRole('tab', { name: 'Media' }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole('tab', { name: 'Ask Dakly' }) as HTMLButtonElement).disabled).toBe(
      true,
    );
  });

  it("lists the customer's latest orders as their delivery history", async () => {
    pastOrders = [
      {
        id: 'o1',
        number: 1064,
        itemPreview: "Women's Kurti (M)",
        recipientName: 'Sadia',
        stage: 'to_pack',
      },
    ];
    respondToPanel();
    show(chatScreenQuerySchema.parse({ chat: chatId }), { canViewOrders: true });
    expect(await screen.findByText('Delivery history')).toBeTruthy();
    expect(screen.getByText("#1064 Women's Kurti (M)")).toBeTruthy();
    expect(screen.getByText('To pack')).toBeTruthy();
    pastOrders = [];
  });

  it('makes an order for the chat from the form', async () => {
    respondToPanel();
    show(chatScreenQuerySchema.parse({ chat: chatId }), {
      canViewCustomers: true,
      canEditOrders: true,
    });
    await screen.findByRole('option', { name: "Women's Kurti" });
    await userEvent.selectOptions(screen.getByLabelText('Product'), kurti.id);
    expect(await screen.findByRole('option', { name: 'L · sold out' })).toHaveProperty(
      'disabled',
      true,
    );
    await userEvent.selectOptions(screen.getByLabelText('Size'), kurti.variants[0]!.id);
    await userEvent.type(screen.getByLabelText('Address'), 'Mirpur 10');
    await userEvent.selectOptions(await screen.findByLabelText('Division'), '1');
    await userEvent.selectOptions(await screen.findByLabelText('District'), '301');
    expect(await screen.findByText('৳1,360')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Create order' }));
    await waitFor(() => expect(posts).toHaveLength(1));
    expect(posts[0]!.path).toBe(`/api/conversations/${chatId}/orders`);
    expect(posts[0]!.body).toMatchObject({
      recipient: { name: 'Sadia Islam', phone: '01712345678', address: 'Mirpur 10', areaId: 301 },
      items: [{ variantId: kurti.variants[0]!.id, quantity: 1 }],
    });
    expect(await screen.findByText(/Order #1004 created/)).toBeTruthy();
  });
});

const kurtiComment: CommentResponse = {
  id: '0193a3c0-7b1e-7c3a-9f00-5a1b2c3d4e70',
  channel: 'messenger',
  externalPostId: 'post-1',
  postCaption: 'Women’s Kurti ৳850',
  authorName: 'Rumana Akter',
  body: 'Price koto?',
  classification: null,
  status: 'new',
  isReply: false,
  publicReplied: false,
  privateRepliedAt: null,
  canReplyPrivately: true,
  commentedAt: '2026-11-19T04:00:00.000000Z',
};

describe('Comments view', () => {
  function respondWithComments(items: CommentResponse[]) {
    const calls: { path: string; method: string }[] = [];
    vi.stubGlobal('fetch', async (path: string, init?: RequestInit) => {
      calls.push({ path, method: init?.method ?? 'GET' });
      const headers = { 'x-session-context': 'verified' };
      if (path.startsWith('/api/comments/') && init?.method === 'POST')
        return Response.json({ ...items[0], status: 'hidden' }, { headers });
      return Response.json({ items, nextCursor: null }, { headers });
    });
    return calls;
  }
  const commentsQuery = chatScreenQuerySchema.parse({ channel: 'comments', post: 'post-1' });

  it('lists the posts with how many comments wait, and opens one post with its comments', async () => {
    respondWithComments([kurtiComment, { ...kurtiComment, id: 'second', status: 'replied' }]);
    show(commentsQuery);
    expect(await screen.findByText('2 comments')).toBeTruthy();
    expect(screen.getByText('To answer:').parentElement?.textContent).toBe('To answer: 1');
    expect(screen.getAllByText('Rumana Akter')).toHaveLength(2);
    expect(screen.getByRole('heading', { name: 'Women’s Kurti ৳850' })).toBeTruthy();
  });

  it('hides a comment through the API', async () => {
    const calls = respondWithComments([kurtiComment]);
    show(commentsQuery);
    await userEvent.click(await screen.findByRole('button', { name: 'Hide comment' }));
    await waitFor(() =>
      expect(calls).toContainEqual({
        path: `/api/comments/${kurtiComment.id}/hide`,
        method: 'POST',
      }),
    );
  });

  it('turns the private reply off once Meta would refuse it', async () => {
    respondWithComments([{ ...kurtiComment, canReplyPrivately: false }]);
    show(commentsQuery);
    const button = await screen.findByRole('button', { name: /Send price by Messenger/ });
    expect((button as HTMLButtonElement).disabled).toBe(true);
  });
});
