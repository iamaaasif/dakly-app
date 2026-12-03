// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { NotificationResponse } from '@dakly/contracts/notifications';

import { NotificationBell } from './notification-bell';
import { sessionContextKey } from '@/lib/session-context';

const navigation = vi.hoisted(() => ({ search: '', replaced: [] as string[] }));
vi.mock('next/navigation', () => ({
  usePathname: () => '/dashboard',
  useRouter: () => ({ replace: (url: string) => navigation.replaced.push(url) }),
  useSearchParams: () => new URLSearchParams(navigation.search),
}));

const reconnect: NotificationResponse = {
  id: '01930b4e-7c1a-7000-8000-000000000001',
  type: 'channel.needs_reconnect',
  category: 'fix_now',
  priority: 1,
  title: 'Reconnect your Facebook page',
  body: 'Dhaka Threads stopped receiving Messenger chats.',
  actionUrl: '/settings',
  status: 'new',
  snoozedUntil: null,
  createdAt: '2026-11-16T04:00:00.000Z',
};

type Reply = (url: URL, init: RequestInit) => Response | Promise<Response>;
function serve(reply: Reply) {
  const requests: { url: URL; init: RequestInit }[] = [];
  vi.stubGlobal('fetch', async (path: string, init: RequestInit) => {
    const url = new URL(path, 'http://localhost');
    requests.push({ url, init });
    const response = await reply(url, init);
    response.headers.set('x-session-context', 'verified');
    return response;
  });
  return requests;
}

function show() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(sessionContextKey, { contextTag: 'verified', currentStore: { id: 'shop' } });
  render(
    <QueryClientProvider client={client}>
      <NotificationBell />
    </QueryClientProvider>,
  );
  return client;
}

const page = (items: NotificationResponse[]) => Response.json({ items, nextCursor: null });

// jsdom has no server to talk to; this socket lets a test open the connection, announce a frame or
// drop it.
class FakeWebSocket {
  static opened: FakeWebSocket[] = [];
  onopen: (() => void) | null = null;
  onmessage: ((message: MessageEvent<string>) => void) | null = null;
  onclose: ((event: CloseEvent) => void) | null = null;
  sent: string[] = [];
  constructor(readonly url: string) {
    FakeWebSocket.opened.push(this);
  }

  send(text: string) {
    this.sent.push(text);
  }

  close() {}

  // The server's answer once the client's resume arrives.
  connect() {
    this.onopen?.();
    this.announce({ type: 'ready' });
  }

  announce(frame: object) {
    this.onmessage?.({ data: JSON.stringify(frame) } as MessageEvent<string>);
  }

  drop() {
    this.onclose?.({ code: 1006 } as CloseEvent);
  }
}
const socket = () => FakeWebSocket.opened.at(-1)!;

beforeEach(() => {
  FakeWebSocket.opened = [];
  vi.stubGlobal('WebSocket', FakeWebSocket);
  navigation.search = 'notifications=all';
  navigation.replaced = [];
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('Notification bell and list', () => {
  it('shows a loading state while the list loads', async () => {
    serve((url) => (url.searchParams.get('status') ? page([]) : new Promise(() => undefined)));
    show();
    expect(await screen.findByText('Loading notifications…')).toBeTruthy();
  });

  it('shows the API error and retries the list', async () => {
    let failing = true;
    serve((url) => {
      if (url.searchParams.get('status')) return page([]);
      return failing
        ? Response.json(
            { error: { code: 'UNAVAILABLE', message: 'Notifications are not available' } },
            { status: 503 },
          )
        : page([reconnect]);
    });
    show();
    await screen.findByText('Notifications are not available');
    failing = false;
    await userEvent.click(screen.getByRole('button', { name: 'Retry notifications' }));
    expect(await screen.findByText('Reconnect your Facebook page')).toBeTruthy();
  });

  it('shows an empty state when the tab has no notifications', async () => {
    serve(() => page([]));
    show();
    expect(await screen.findByText(/Nothing here yet/)).toBeTruthy();
    expect(
      screen.getByRole('button', { name: 'Open notifications, 0 unread', hidden: true }),
    ).toBeTruthy();
  });

  it('finds an older pending notification when the first page contains only completed cards', async () => {
    serve((url) => {
      if (url.searchParams.get('status')) return page([]);
      if (url.searchParams.get('cursor')) return page([reconnect]);
      return Response.json({
        items: [{ ...reconnect, status: 'done', title: 'Completed card' }],
        nextCursor: reconnect.id,
      });
    });
    show();
    const older = await screen.findByRole('button', { name: 'Show older notifications' });
    expect(screen.queryByText('Nothing here yet')).toBeNull();
    expect(screen.queryByText('Completed card')).toBeNull();
    await userEvent.click(older);
    expect(await screen.findByText('Reconnect your Facebook page')).toBeTruthy();
  });

  it('loads completed notifications in the Done view without showing pending cards', async () => {
    navigation.search = 'notifications=all&notificationView=done';
    const requests = serve((url) => {
      const status = url.searchParams.get('status');
      if (status === 'new') return page([]);
      if (status === 'done') return page([{ ...reconnect, status: 'done' }]);
      return page([{ ...reconnect, title: 'Pending notification' }]);
    });
    show();
    expect(await screen.findByText('Reconnect your Facebook page')).toBeTruthy();
    expect(screen.queryByText('Pending notification')).toBeNull();
    expect(requests.some(({ url }) => url.searchParams.get('status') === 'done')).toBe(true);
  });

  it('shows the unread count and the cards of the tab in the URL', async () => {
    navigation.search = 'notifications=fix_now';
    const requests = serve(() => page([reconnect]));
    show();
    const card = await screen.findByRole('article');
    expect(within(card).getByText('New')).toBeTruthy();
    expect(within(card).getByRole('link', { name: 'Open' }).getAttribute('href')).toBe('/settings');
    expect(
      screen.getByRole('button', { name: 'Open notifications, 1 unread', hidden: true }),
    ).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'Fix now' }).getAttribute('aria-selected')).toBe('true');
    const list = requests.find(({ url }) => !url.searchParams.get('status'))!;
    expect(list.url.searchParams.get('category')).toBe('fix_now');
    await userEvent.click(screen.getByRole('tab', { name: 'Billing' }));
    expect(navigation.replaced).toEqual(['/dashboard?notifications=billing']);
  });

  it('marks all notifications as read without moving them to Done', async () => {
    let status: NotificationResponse['status'] = 'new';
    serve((url, init) => {
      if (init.method === 'POST' && url.pathname === '/api/notifications/seen') {
        status = 'seen';
        return new Response(null, { status: 204 });
      }
      if (url.searchParams.get('status') === 'new') {
        return page(status === 'new' ? [reconnect] : []);
      }
      return page([{ ...reconnect, status }]);
    });
    show();
    await screen.findByRole('button', { name: 'Open notifications, 1 unread', hidden: true });
    await userEvent.click(screen.getByRole('button', { name: 'Mark all as read' }));
    await screen.findByRole('button', { name: 'Open notifications, 0 unread', hidden: true });
    expect(await screen.findByText('Seen')).toBeTruthy();
    expect(screen.getByText('Reconnect your Facebook page')).toBeTruthy();
  });

  it('marks a card done and refreshes the unread count', async () => {
    let status: NotificationResponse['status'] = 'new';
    serve((url, init) => {
      if (init.method === 'POST') {
        status = 'done';
        return new Response(null, { status: 204 });
      }
      if (url.searchParams.get('status') === 'new')
        return page(status === 'new' ? [reconnect] : []);
      return page([{ ...reconnect, status }]);
    });
    show();
    await screen.findByRole('button', { name: 'Open notifications, 1 unread', hidden: true });
    await userEvent.click(screen.getByRole('button', { name: 'Done' }));
    await screen.findByRole('button', { name: 'Open notifications, 0 unread', hidden: true });
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Done' })).toBeNull());
    expect(screen.queryByRole('button', { name: 'Mark seen' })).toBeNull();
    expect(screen.queryByText('Reconnect your Facebook page')).toBeNull();
  });

  it('snoozes a card until the picked time and shows a refused change', async () => {
    const requests = serve((_url, init) =>
      init.method === 'POST'
        ? Response.json(
            {
              error: {
                code: 'SNOOZE_NOT_IN_FUTURE',
                message: 'Choose a snooze time in the future',
              },
            },
            { status: 400 },
          )
        : page([reconnect]),
    );
    show();
    await screen.findByText('Reconnect your Facebook page');
    await userEvent.click(screen.getByText('Snooze', { selector: 'summary' }));
    fireEvent.change(screen.getByLabelText('Snooze until'), {
      target: { value: '2026-11-20T09:30' },
    });
    await userEvent.click(screen.getByRole('button', { name: 'Snooze' }));
    expect(await screen.findByRole('alert')).toHaveProperty(
      'textContent',
      'Choose a snooze time in the future',
    );
    const snooze = requests.find(({ init }) => init.method === 'POST')!;
    expect(snooze.url.pathname).toBe(`/api/notifications/${reconnect.id}/snooze`);
    expect(JSON.parse(String(snooze.init.body))).toEqual({
      until: new Date('2026-11-20T09:30').toISOString(),
    });
  });

  it('asks for a snooze time before sending', async () => {
    const requests = serve(() => page([reconnect]));
    show();
    await screen.findByText('Reconnect your Facebook page');
    await userEvent.click(screen.getByText('Snooze', { selector: 'summary' }));
    fireEvent.submit(screen.getByRole('button', { name: 'Snooze' }).closest('form')!);
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(requests.some(({ init }) => init.method === 'POST')).toBe(false);
  });

  it('hides the bell without a current shop', () => {
    const client = new QueryClient();
    client.setQueryData(sessionContextKey, { contextTag: 'verified', currentStore: null });
    render(
      <QueryClientProvider client={client}>
        <NotificationBell />
      </QueryClientProvider>,
    );
    expect(screen.queryByRole('button', { name: /Open notifications/ })).toBeNull();
  });
});

describe('Live notification updates', () => {
  const unreadRequests = (requests: { url: URL }[]) =>
    requests.filter(({ url }) => url.searchParams.get('status') === 'new').length;

  it('shows a card the socket announces without a reload', async () => {
    let isCreated = false;
    serve(() => page(isCreated ? [reconnect] : []));
    show();
    await screen.findByRole('button', { name: 'Open notifications, 0 unread', hidden: true });
    expect(FakeWebSocket.opened.map(({ url }) => url)).toEqual([
      'ws://localhost:3000/api/realtime',
    ]);
    socket().connect();
    expect(JSON.parse(socket().sent[0]!)).toEqual({ type: 'resume' });
    isCreated = true;
    socket().announce({ type: 'notification', id: reconnect.id, data: reconnect });
    await screen.findByRole('button', { name: 'Open notifications, 1 unread', hidden: true });
    expect(await screen.findByText('Reconnect your Facebook page')).toBeTruthy();
  });

  it('reads the chats again when the socket signals an inbox change', async () => {
    serve(() => page([]));
    const client = show();
    const refetch = vi.spyOn(client, 'invalidateQueries');
    const conversationId = crypto.randomUUID();
    socket().connect();
    socket().announce({ type: 'inbox', data: { conversationId } });
    // Only that chat's thread and the list are read, not every chats query.
    await waitFor(() => {
      const keys = refetch.mock.calls.map(([filters]) => filters?.queryKey);
      expect(
        keys.some(
          (key) => key?.[0] === 'chats' && key[2] === 'messages' && key[3] === conversationId,
        ),
      ).toBe(true);
      expect(keys.some((key) => key?.[0] === 'chats' && key[2] === 'list')).toBe(true);
    });
  });

  it('polls every 15 seconds while the socket is down and stops once it is back', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    // No wait before the client reconnects, so real timers can carry the test on.
    vi.spyOn(Math, 'random').mockReturnValue(0);
    const requests = serve(() => page([]));
    show();
    await screen.findByRole('button', { name: 'Open notifications, 0 unread', hidden: true });
    socket().connect();
    // The first connection reads once more, for anything that arrived before it was open.
    await waitFor(() => expect(unreadRequests(requests)).toBe(2));
    vi.advanceTimersByTime(15_000);
    expect(unreadRequests(requests)).toBe(2);
    socket().drop();
    vi.advanceTimersByTime(15_000);
    await waitFor(() => expect(unreadRequests(requests)).toBe(3));
    vi.advanceTimersByTime(15_000);
    await waitFor(() => expect(unreadRequests(requests)).toBe(4));
    await waitFor(() => expect(FakeWebSocket.opened).toHaveLength(2));
    socket().connect();
    await waitFor(() => expect(unreadRequests(requests)).toBe(5));
    vi.advanceTimersByTime(120_000);
    expect(unreadRequests(requests)).toBe(5);
  });

  it('moves to the long-poll route after two upgrades that fail', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    // No wait before the client reconnects, so real timers can carry the test on.
    vi.spyOn(Math, 'random').mockReturnValue(0);
    // The server holds every poll after the first, as it does when nothing has happened.
    let polls = 0;
    const requests = serve((url) => {
      if (url.pathname !== '/api/realtime/poll') return page([]);
      return polls++ === 0
        ? Response.json({ pollId: crypto.randomUUID(), reset: false, frames: [] })
        : new Promise<Response>(() => undefined);
    });
    show();
    await screen.findByRole('button', { name: 'Open notifications, 0 unread', hidden: true });
    socket().drop();
    await vi.waitFor(() => expect(FakeWebSocket.opened).toHaveLength(2));
    socket().drop();
    await vi.waitFor(() =>
      expect(requests.some(({ url }) => url.pathname === '/api/realtime/poll')).toBe(true),
    );
    expect(FakeWebSocket.opened).toHaveLength(2);
  });
});
